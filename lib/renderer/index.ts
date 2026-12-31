import { artNames, type Art, type Output } from "../domain/blueprint";
import { buildHTML } from "./build";
import baseJS from "./runtime/base.js?raw";
import baseCSS from "./runtime/base.css?raw";
import weeklyJS from "./runtime/weekly.js?raw";
import weeklyCSS from "./runtime/weekly.css?raw";
import recordsJS from "./runtime/records.js?raw";
import recordsCSS from "./runtime/records.css?raw";
import scene3dJS from "./runtime/scene3d.js?raw";
import meshJS from "./runtime/mesh.js?raw";
import meshCSS from "./runtime/mesh.css?raw";
import scene3dCSS from "./runtime/scene3d.css?raw";
import gamesJS from "./runtime/games.js?raw";
import gamesCSS from "./runtime/games.css?raw";
import focusJS from "./runtime/focus.js?raw";
import focusCSS from "./runtime/focus.css?raw";
import showcaseJS from "./runtime/showcase.js?raw";
import showcaseCSS from "./runtime/showcase.css?raw";

const source = {
  base: { js: baseJS, css: baseCSS },
  weekly: { js: weeklyJS, css: weeklyCSS },
  records: { js: recordsJS, css: recordsCSS },
  focus: { js: focusJS, css: focusCSS },
  games: { js: gamesJS, css: gamesCSS },
  scene3d: { js: scene3dJS, css: scene3dCSS },
  mesh: { js: meshJS, css: meshCSS },
  showcase: { js: showcaseJS, css: showcaseCSS },
};
export function compile(output: Output) {
  return output.type === "code" ? output.html : buildHTML(output.plan, source);
}
const artCache = new Map<Art, Promise<string>>();
function encodedArt(name: Art) {
  const cached = artCache.get(name);
  if (cached) return cached;
  const task = fetch("/art/" + name + ".webp").then(async (res) => {
    if (!res.ok) throw new Error("无法读取本地插画，请重试。");
    const blob = await res.blob();
    return new Promise<string>((ok, err) => {
      const reader = new FileReader();
      reader.onload = () => ok(String(reader.result));
      reader.onerror = err;
      reader.readAsDataURL(blob);
    });
  });
  artCache.set(name, task);
  task.catch(() => artCache.delete(name));
  return task;
}
export async function inlineArt(html: string) {
  const replacements = await Promise.all(
    artNames
      .filter((name) => html.includes("/art/" + name + ".webp"))
      .map(async (name) => ({ src: "/art/" + name + ".webp", uri: await encodedArt(name) })),
  );
  for (const { src, uri } of replacements) html = html.replaceAll(src, uri);
  return html;
}

export { exportFile } from "./file";
