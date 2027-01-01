import { createServer, type ServerResponse } from "node:http";
import { createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { join, extname, resolve, sep } from "node:path";
import { containerProvider, loadEnvironment, providerFromEnv } from "./config";
import { root } from "./paths";
import { StudioStore } from "./store";
import { createApi } from "./api";
import { alreadyRunning, openLocal } from "./launch";

const dev = process.argv.includes("--dev");
const container = process.argv.includes("--container");
if (container && dev) throw new Error("容器只运行生产构建。");
if (!container) loadEnvironment();
const port = Number(process.env.PORT ?? 5173);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("PORT 必须为 1 到 65535 的端口号。");
const url = "http://127.0.0.1:" + port + "/";
const open = process.argv.includes("--open");
if (open && (await alreadyRunning(url))) {
  console.log("Kite 已在运行  " + url);
  openLocal(url);
  process.exit(0);
}
const dir = resolve(root, process.env.KITE_DATA_DIR || ".kite");
const dist = join(root, "dist");
if (!dev && !existsSync(join(dist, "index.html"))) throw new Error("请先运行 npm run build");
mkdirSync(dir, { recursive: true });
const store = new StudioStore(join(dir, "studio.sqlite"));
const api = createApi(store, container ? containerProvider() : providerFromEnv());
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};
function serve(url: string, res: ServerResponse) {
  let file;
  try {
    file = resolve(dist, "." + decodeURIComponent(url.split("?")[0]));
  } catch {
    res.writeHead(400).end();
    return;
  }
  if (file === dist) file = join(dist, "index.html");
  if (
    !file.startsWith(dist + sep) ||
    file.includes("\0") ||
    !existsSync(file) ||
    !statSync(file, { throwIfNoEntry: false })?.isFile()
  ) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, {
    "content-type": types[extname(file)] || "application/octet-stream",
    "cache-control": file.includes(sep + "assets" + sep)
      ? "public, max-age=31536000, immutable"
      : file.endsWith(".q4")
        ? "public, max-age=86400"
        : "no-cache",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-frame-options": "DENY",
    "content-security-policy":
      "frame-ancestors 'none'; frame-src 'self'; object-src 'none'; base-uri 'none'",
  });
  createReadStream(file)
    .on("error", () => res.destroy())
    .pipe(res);
}

const server = createServer((req, res) => {
  const url = req.url ?? "/";
  if (!["127.0.0.1:" + port, "localhost:" + port].includes(req.headers.host ?? "")) {
    res.writeHead(403).end("Local access only");
    return;
  }
  if (url.startsWith("/api/")) {
    void api(req, res);
    return;
  }
  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { allow: "GET, HEAD" }).end();
    return;
  }
  if (devServer) devServer.middlewares(req, res);
  else serve(url, res);
});
const devServer = dev
  ? await (
      await import("vite")
    ).createServer({
      root,
      server: { middlewareMode: true, hmr: { server }, cors: false },
      appType: "spa",
    })
  : null;

server.once("error", (err) => {
  console.error("无法启动 Kite，请检查端口 " + port + " 是否被占用。", err.name);
  process.exit(1);
});
// Compose publishes this port only on the host loopback interface. The Host
// and Origin checks above also apply to traffic inside the container network.
server.listen(port, container ? "0.0.0.0" : "127.0.0.1", () => {
  console.log("Kite  " + url + "  [" + (dev ? "development" : "production") + "]");
  if (open) openLocal(url);
});
for (const event of ["SIGINT", "SIGTERM"] as const)
  process.once(event, async () => {
    await devServer?.close();
    server.close();
    server.closeAllConnections();
    store.close();
    process.exit(0);
  });
