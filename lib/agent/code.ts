import { parse } from "acorn";
import { z } from "zod";
import { LIMITS } from "../domain/blueprint";

const meta = /^\s*<kite-meta>\s*([^\n]+?)\s*<\/kite-meta>/i;
export function metadata(raw: string): { name?: string; summary?: string } {
  try {
    const m = raw.match(meta);
    if (!m) return {};
    const value = JSON.parse(m[1]);
    return {
      name: typeof value?.name === "string" ? value.name.trim().slice(0, 48) : undefined,
      summary: typeof value?.summary === "string" ? value.summary.trim().slice(0, 800) : undefined,
    };
  } catch {
    return {};
  }
}
export function stripFence(raw: string) {
  return raw
    .trim()
    .replace(/^\x60{3}(?:json|html|xml)?\s*/i, "")
    .replace(/\s*\x60{3}$/, "")
    .trim();
}
export function stripMeta(raw: string) {
  return stripFence(stripFence(raw).replace(meta, ""));
}
const edits = z
  .array(z.object({ find: z.string().min(1), replace: z.string() }).strict())
  .min(1)
  .max(35);
// Line delimiters let the model quote JS templates and multiline HTML verbatim.
// Never fuzzy-match. A partial edit must not be committed on a later failure.
export function readChanges(raw: string) {
  const text = stripFence(raw).replace(/\r\n?/g, "\n");
  if (text.startsWith("[")) return edits.parse(JSON.parse(text));
  const lines = text.split("\n");
  const changes = [];
  let i = 0;
  function section(end: string) {
    const start = i;
    while (i < lines.length && lines[i].trim() !== end) {
      if (/^(?:<<<<<<< SEARCH|=======|>>>>>>> REPLACE)$/.test(lines[i].trim()))
        throw Error("代码补丁分隔符顺序错误。");
      i++;
    }
    if (i === lines.length) throw Error("代码补丁不完整。");
    return lines.slice(start, i++).join("\n");
  }
  while (i < lines.length) {
    const line = lines[i++].trim();
    if (!line) continue;
    if (line !== "<<<<<<< SEARCH") throw Error("代码补丁格式错误。");
    changes.push({ find: section("======="), replace: section(">>>>>>> REPLACE") });
  }
  return edits.parse(changes);
}
export function applyPatch(before: string, raw: string) {
  const changes = readChanges(raw);
  let next = before;
  const crlf = before.includes("\r\n") && !/(^|[^\r])\n/.test(before);
  for (const change of changes) {
    const edit = crlf
      ? { find: change.find.replace(/\r?\n/g, "\r\n"), replace: change.replace.replace(/\r?\n/g, "\r\n") }
      : change;
    const index = next.indexOf(edit.find);
    if (index < 0 || index !== next.lastIndexOf(edit.find))
      throw new Error("局部修改没有唯一匹配到原代码，请返回完整页面。");
    next = next.slice(0, index) + edit.replace + next.slice(index + edit.find.length);
    if (next.length > LIMITS.html) throw new Error("修改后的页面过长。");
  }
  return next;
}
export function parseDocument(raw: string, previous?: string) {
  const output = stripMeta(raw);
  const patch = output.match(/^<kite-patch>\s*([\s\S]*?)\s*<\/kite-patch>$/i);
  let html: string;
  if (!patch && /^<kite-patch>/i.test(output)) throw new Error("代码补丁不完整。");
  if (patch) {
    if (!previous) throw new Error("首版必须是完整 HTML。");
    try {
      html = applyPatch(previous, patch[1]);
    } catch {
      throw new Error("代码补丁匹配失败，请基于原版返回完整 HTML。");
    }
  } else {
    const begin = output.search(/<!doctype\s+html|<html[\s>]/i),
      end = output.toLowerCase().lastIndexOf("</html>");
    if (begin < 0 || end < begin) throw new Error("代码缺少完整的 HTML 文档，请返回整个页面。");
    html = output.slice(begin, end + 7);
  }
  if (html.trim() === previous?.trim()) throw new Error("没有检测到新的代码变化。");
  const info = metadata(raw);
  const title = html.match(/<title[^>]*>([^<\n]+)<\/title>/i)?.[1]?.trim();
  return {
    ...(patch ? { changes: readChanges(patch[1]).length } : {}),
    name: (info.name || title || "新应用").slice(0, 48),
    summary:
      info.summary ||
      (previous ? "已更新应用，预览中可以体验修改后的效果。" : "应用已生成，可以在预览中直接使用。"),
    html,
  };
}
export function checkHTML(html: string) {
  if (html.length > LIMITS.html) throw new Error("代码过长，单个页面最多 " + LIMITS.html + " 个字符。");
  if (!/<body(?:\s|>)/i.test(html) || !/<\/body\s*>/i.test(html) || !/<\/html\s*>/i.test(html))
    throw new Error("页面结构不完整，缺少 body 或 html 结束标签。");
  if (/<(?:iframe|object|embed)\b|<meta\b[^>]*http-equiv=["']?refresh\b/i.test(html))
    throw new Error("本地预览不允许嵌套外部页面或自动跳转。");
  if (/<link\b[^>]*rel=["']?stylesheet|<script\b[^>]*\ssrc\s*=|@import\s+(?:url\(|["'])/i.test(html))
    throw new Error("应用依赖外部样式或脚本，需要改为自包含代码。");
  for (const script of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    if (
      /type\s*=\s*['"](?:application\/(?:json|ld\+json)|text\/(?:plain|template)|importmap)/i.test(
        script[1],
      )
    )
      continue;
    try {
      parse(script[2], {
        ecmaVersion: "latest",
        sourceType: /module/i.test(script[1]) ? "module" : "script",
      });
    } catch (e) {
      throw new Error("脚本语法错误：" + (e as Error).message.slice(0, 170));
    }
  }
}
