import { blueprintSchema, type Art, type Blueprint, type Kind } from "../domain/blueprint";
import { rulesCSS } from "../domain/visual";

export const modules = [
  "base",
  "records",
  "weekly",
  "showcase",
  "focus",
  "games",
  "mesh",
  "scene3d",
] as const;
export type ModuleName = (typeof modules)[number];
export type ModuleSource = Record<ModuleName, { js: string; css: string }>;
export function runtimeFor(kind: Kind): ModuleName {
  if (["landing", "gallery", "shop"].includes(kind)) return "showcase";
  if (kind === "focus") return "focus";
  if (["quiz", "picker", "memory", "drawing", "calculator", "flashcards"].includes(kind)) return "games";
  if (kind === "scene3d") return "scene3d";
  return "records";
}
export function safeJSON(value: unknown, indent = 0) {
  return JSON.stringify(value, null, indent)
    .replaceAll("<", "\\u003c")
    .replaceAll("\u2028", "\\u2028")
    .replaceAll("\u2029", "\\u2029");
}
export const escapeText = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

export function buildHTML(input: Blueprint, source: ModuleSource): string {
  const plan = blueprintSchema.parse(input);
  const use = new Set<ModuleName>(["base"]);
  const assets = new Set<Art>();
  for (const s of plan.sections) {
    const group = runtimeFor(s.kind);
    if (group === "scene3d") use.add("mesh");
    use.add(group);
    if (group === "records" && s.options.weekly) use.add("weekly");
    if (["showcase", "focus"].includes(group)) assets.add(s.options.art);
    if (s.kind === "gallery") {
      assets.add("atlas");
      assets.add("coast");
      assets.add("dusk");
    }
  }
  const art = Object.fromEntries([...assets].map((name) => [name, "/art/" + name + ".webp"]));
  const combine = (key: "css" | "js") => [...use].map((id) => source[id][key].trim()).join("\n\n");
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(plan.accent.slice(i, i + 2), 16));
  const ink = (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#162137" : "#fff";
  return `<!doctype html>
<html lang="zh-CN" data-style="${plan.look}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeText(plan.name)}</title>
<style>
:root { --accent: ${plan.accent}; --fg: ${ink}; }
${combine("css")}
:root { --fg: ${ink}; }
${rulesCSS(plan.localStyles ?? [])}
</style>
</head>
<body>
<div id="root"></div>
<div id="message" hidden role="status"></div>
<script>
"use strict";
const APP = ${safeJSON(plan, 2)};
const ART = ${safeJSON(art, 2)};
const pages = Object.create(null);

${combine("js")}

render();
</script>
</body>
</html>`;
}
