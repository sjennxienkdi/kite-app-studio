// Only this prebuilt directory goes to a static host. The Node service,
// Git tree, SQLite files, dotenv settings and project backups stay private.
import { lstatSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../outputs/railway/site/", import.meta.url));
const index = join(root, "index.html");
const relay = process.env.VITE_KITE_RELAY || "";
if (relay && !/^https:\/\/[a-z0-9-]+\.up\.railway\.app$/.test(relay))
  throw Error("Invalid HTTPS relay origin");
const html = readFileSync(index, "utf8")
  .replace(
    "Kite 是在本机运行的 AI 应用工作台。",
    relay
      ? "Kite 支持端侧生成与可选的在线智能编程，项目保存在当前浏览器。"
      : "Kite 在线试玩使用端侧 AI，项目只保存在当前浏览器。",
  )
  .replace(
    "<title>Kite · AI 应用工坊</title>",
    '<meta name="robots" content="noindex,nofollow" />\n    <title>Kite · 在线试玩</title>',
  );
writeFileSync(index, html);
writeFileSync(join(root, "robots.txt"), "User-agent: *\nDisallow: /\n");
writeFileSync(
  join(root, "404.html"),
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>找不到页面 · Kite</title><h1>找不到这个页面</h1><a href="/">返回 Kite 工作台</a></html>\n',
);
writeFileSync(
  join(root, "_headers"),
  `/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  X-Robots-Tag: noindex, nofollow
  Content-Security-Policy: frame-ancestors 'none'; frame-src 'self'; connect-src 'self'${relay ? " " + relay : ""}; base-uri 'none'; object-src 'none'; form-action 'none'
`,
);
const allowed =
  /^(?:(?:index|404)\.html|robots\.txt|_headers|kite\.svg|THIRD_PARTY_NOTICES\.txt|assets\/[\w.-]+\.(?:css|js|woff2|svg|webp|png)|art\/(?:coast|bake|dusk|atlas)\.webp|art\/keyset\.png|model\/(?:(?:worker|bge)\.mjs|(?:lexicon|encoder)\.q4|vocab\.json|intents\.(?:f32|json)))$/;
let usesRelay = false;
let bytes = 0,
  files = 0,
  browserStore = false;
for (const raw of readdirSync(root, { recursive: true })) {
  const path = join(root, raw),
    name = raw.replaceAll("\\", "/");
  const stat = lstatSync(path);
  if (stat.isDirectory()) continue;
  if (!stat.isFile() || !allowed.test(name) || stat.size > 25 * 1024 * 1024)
    throw Error("Unexpected static deploy input: " + name);
  const data = readFileSync(path);
  if (/\.js$/.test(name)) {
    if (relay && data.includes(relay)) usesRelay = true;
    if (data.includes("这个浏览器中没有该项目")) browserStore = true;
    if (
      data.includes("x-kite-client") ||
      data.includes("OPENAI_API_KEY") ||
      data.includes("127.0.0.1:3425") ||
      data.includes("BEGIN PRIVATE KEY") ||
      data.includes("/run/secrets/") ||
      data.includes("kite-inference-link-v1.") ||
      data.includes("host.docker.internal")
    )
      throw Error("Server client or private configuration in demo bundle: " + name);
  }
  files++;
  bytes += data.length;
}
if (!browserStore || !html.includes("noindex")) throw Error("Expected the browser-only build.");
if (relay && !usesRelay) throw Error("Missing trial UI");
console.log("Static demo ready in outputs/railway/site (" + files + " files, " + bytes + " bytes)");
