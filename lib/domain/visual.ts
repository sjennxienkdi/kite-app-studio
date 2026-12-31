import { z } from "zod";
import type { Output } from "./blueprint";

// Only the selector subset produced by visual-bridge.js may enter an export.
// Paths deliberately exclude text, form values and arbitrary CSS code.
const part = /^[a-z][a-z0-9-]{0,38}(?:[.#][A-Za-z_][\w-]{0,48}){0,2}(?::nth-of-type\([1-9]\d{0,4}\))?$/;
const path = z
  .string()
  .min(1)
  .max(640)
  .refine((s) => {
    const parts = s.split(">");
    return (
      parts[0] === "body" && parts.length > 1 && parts.length <= 17 && parts.every((p) => part.test(p))
    );
  });
const color = z.string().regex(/^#[0-9a-f]{6}$/i);
const properties = z
  .object({
    color: color.optional(),
    backgroundColor: color.optional(),
    fontSize: z.number().int().min(8).max(128).optional(),
    fontWeight: z.enum(["400", "500", "600", "700", "800"]).optional(),
    borderRadius: z.number().int().min(0).max(160).optional(),
    textAlign: z.enum(["left", "center", "right"]).optional(),
  })
  .strict();
export const visualRuleSchema = z.object({ path, props: properties }).strict();
export type VisualRule = z.infer<typeof visualRuleSchema>;
export type VisualProps = VisualRule["props"];
export const pickedElementSchema = z
  .object({
    path,
    group: path,
    literal: z.string().max(200).optional(),
    matches: z.number().int().min(1).max(100000),
    tag: z.string().regex(/^[a-z][a-z0-9-]{0,38}$/),
    label: z.string().max(62),
    color,
    backgroundColor: color.nullable(),
    fontSize: z.number().int().min(0).max(4096),
    borderRadius: z.number().int().min(0).max(99999),
    fontWeight: z.number().int().min(1).max(1000),
    textAlign: z.string().max(20),
  })
  .strict();
export type PickedElement = z.infer<typeof pickedElementSchema>;
export const selectedMarker = "【点选修改】";
// The element's runtime label can contain a user's record. Only attach a
// static text node when the source resolver found an unambiguous match.
export function selectionPrompt(
  element: PickedElement,
  similar: boolean,
  staticText: string | undefined,
  request: string,
) {
  const target = pickedElementSchema.parse(element);
  const selector = similar ? target.group : target.path;
  const title = staticText?.trim().replace(/\s+/g, " ").slice(0, 65);
  return [
    selectedMarker +
      " " +
      (similar ? "同类元素" : "选中元素") +
      " <" +
      target.tag +
      ">" +
      (title ? " " + JSON.stringify(title) : ""),
    "页面位置 " + selector,
    request.trim(),
  ]
    .filter(Boolean)
    .join("\n");
}
export function rulesCSS(rules: VisualRule[]) {
  const names = {
    color: "color",
    backgroundColor: "background-color",
    fontSize: "font-size",
    borderRadius: "border-radius",
    fontWeight: "font-weight",
    textAlign: "text-align",
  };
  return rules
    .map((raw) => {
      const rule = visualRuleSchema.parse(raw);
      const lines = (Object.keys(rule.props) as (keyof VisualProps)[])
        .filter((k) => rule.props[k] !== undefined)
        .map(
          (k) =>
            names[k] +
            ":" +
            rule.props[k] +
            (k === "fontSize" || k === "borderRadius" ? "px" : "") +
            "!important",
        );
      return lines.length ? rule.path + "{" + lines.join(";") + "}" : "";
    })
    .filter(Boolean)
    .join("\n");
}
export function mergeRules(before: VisualRule[], changes: VisualRule[]) {
  const next = new Map(before.map((r) => [r.path, r.props]));
  for (const rule of changes) {
    const { path, props } = visualRuleSchema.parse(rule);
    if (!Object.keys(props).length) continue;
    const merged = { ...next.get(path), ...props };
    next.delete(path);
    next.set(path, merged);
  }
  if (next.size > 100) throw new Error("此应用的局部样式已达到 100 条，请在源码中整理样式后重试。");
  return Array.from(next, ([path, props]) => ({ path, props }));
}
export function applyVisualRules(output: Output, changes: VisualRule[]): Output {
  const css = rulesCSS(changes);
  if (!css) throw Error("请先修改选中元素的样式。");
  if (output.type === "app") {
    return {
      type: "app",
      plan: { ...output.plan, localStyles: mergeRules(output.plan.localStyles ?? [], changes) },
    };
  }
  const markup = "<style data-kite-visual>\n" + css + "\n</style>\n";
  const html = output.html;
  const headEnd = html.search(/<\/head\s*>/i);
  const beforeBody = html.search(/<body[\s>]/i);
  const pos = headEnd >= 0 && headEnd < beforeBody ? headEnd : beforeBody;
  if (pos < 0) throw Error("没有找到可以添加样式的文档节点。");
  return { type: "code", html: html.slice(0, pos) + markup + html.slice(pos) };
}
