import { parse, type DefaultTreeAdapterTypes as Tree } from "parse5";
import type { Output } from "./blueprint";
import { escapeText } from "../renderer/build";
import type { PickedElement } from "./visual";

type TextPosition =
  | { kind: "page"; page: number; field: "title" | "subtitle" }
  | { kind: "literal"; start: number; end: number };
type TextTarget = Pick<PickedElement, "tag" | "literal" | "path">;
export type CopyEdit = { element: TextTarget; text: string };
const supported = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "small",
  "span",
  "a",
  "button",
  "strong",
  "em",
  "label",
  "div",
  "li",
  "b",
  "figcaption",
  "caption",
  "legend",
  "summary",
  "th",
]);
function elements(node: Tree.ParentNode): Tree.Element[] {
  return node.childNodes.filter((child): child is Tree.Element => "tagName" in child);
}

// The selection originated in a running document. Only map it back if every
// component of the path also identifies the same literal in the saved source.
// This avoids treating rendered user data or embedded JS strings as UI copy.
function byPath(body: Tree.Element, path: string) {
  const parts = path.split(">");
  if (parts.shift() !== "body") return;
  let current = body;
  for (const segment of parts) {
    const tag = segment.match(/^[a-z][\w-]*/i)?.[0];
    const siblings = elements(current).filter((node) => node.tagName === tag);
    const nth = segment.match(/:nth-of-type\((\d+)\)$/)?.[1];
    const tokens = segment.match(/[.#][\w-]+/g) ?? [];
    const candidates = siblings.filter(
      (node, i) =>
        (!nth || Number(nth) === i + 1) &&
        tokens.every((t) => {
          const attr =
            node.attrs.find((a) => a.name === (t.startsWith("#") ? "id" : "class"))?.value ?? "";
          return t.startsWith("#") ? attr === t.slice(1) : attr.split(/\s+/).includes(t.slice(1));
        }),
    );
    if (candidates.length !== 1) return;
    current = candidates[0];
  }
  return current;
}
export function textResolver(output: Output) {
  let body: Tree.Element | undefined;
  if (output.type === "code") {
    const root = elements(parse(output.html, { sourceCodeLocationInfo: true })).find(
      (e) => e.tagName === "html",
    );
    body = root && elements(root).find((e) => e.tagName === "body");
  }
  return (target: TextTarget): TextPosition | undefined => {
    const { literal, tag, path } = target;
    if (!literal || !supported.has(tag)) return;
    if (output.type === "app") {
      if (tag !== "h1" && tag !== "p") return;
      const field = tag === "h1" ? "title" : "subtitle";
      const indexes = output.plan.sections.flatMap((s, i) =>
        s[field].trim() === literal && path.split(">").some((p) => p.startsWith("main.page." + s.kind))
          ? [i]
          : [],
      );
      if (indexes.length === 1) return { kind: "page", page: indexes[0], field };
      return;
    }
    if (!body) return;
    const node = byPath(body, path);
    if (
      !node ||
      node.tagName !== tag ||
      node.childNodes.length !== 1 ||
      node.namespaceURI !== "http://www.w3.org/1999/xhtml"
    )
      return;
    const child = node.childNodes[0];
    if (!("value" in child) || child.nodeName !== "#text" || child.value.trim() !== literal) return;
    const area = child.sourceCodeLocation;
    if (!area) return;
    return { kind: "literal", start: area.startOffset, end: area.endOffset };
  };
}
export function applyCopy(output: Output, items: CopyEdit[]): Output {
  if (!items.length) return output;
  const locate = textResolver(output);
  const source = output.type === "code" ? output.html : "";
  const plan = output.type === "app" ? structuredClone(output.plan) : null;
  const patches: { start: number; end: number; text: string }[] = [];
  for (const { element, text } of items) {
    const target = locate(element);
    if (!target || !text.trim()) throw Error("有文字无法定位或为空，请重新选择。");
    if (text.length > (target.kind === "page" && target.field === "title" ? 60 : 200))
      throw Error("编辑的文字过长，请精简后重试。");
    if (target.kind === "page" && plan) {
      plan.sections[target.page][target.field] = text.trim();
      if (target.page === 0 && target.field === "title") plan.name = text.trim();
    }
    if (target.kind === "literal") {
      const original = source.slice(target.start, target.end);
      const leading = original.match(/^\s*/)?.[0] ?? "";
      const trailing = original.match(/\s*$/)?.[0] ?? "";
      patches.push({ ...target, text: leading + escapeText(text.trim()) + trailing });
    }
  }
  if (plan) return { type: "app", plan };
  let html = source;
  let boundary = source.length;
  for (const { start, end, text } of patches.sort((a, b) => b.start - a.start)) {
    if (end > boundary) throw Error("有多处文字修改指向相同位置，请保留其中一处。");
    html = html.slice(0, start) + text + html.slice(end);
    boundary = start;
  }
  return { type: "code", html };
}
