import { type IncomingMessage, type ServerResponse } from "node:http";
import { once } from "node:events";
import { z } from "zod";
import {
  backupLimit,
  backupSchema,
  commitSchema,
  generationSchema,
  HttpError,
  idSchema,
  renameSchema,
  reviewChangeSchema,
  type StreamEvent,
} from "../lib/domain/protocol";
import { checkHTML } from "../lib/agent/code";
import { LIMITS } from "../lib/domain/blueprint";
import { askProvider } from "./agent/provider";
import { generationDeadline } from "./agent/deadline";
import type { Provider } from "./config";
import type { StudioStore } from "./store";

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

async function body(req: IncomingMessage, max = 1_000_000): Promise<unknown> {
  if (!req.headers["content-type"]?.toLowerCase().startsWith("application/json"))
    throw new HttpError(415, "只接受 JSON 请求。");
  if (Number(req.headers["content-length"]) > max) throw new HttpError(413, "请求过大。");
  const data: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, "请求过大。");
    data.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(data).toString("utf8"));
  } catch {
    throw new HttpError(400, "请求格式不正确。");
  }
}
const patchSchema = z
  .object({
    base: z.number().int().nonnegative().safe(),
    operationId: idSchema.optional(),
    clear: z.boolean(),
    changes: z
      .record(
        z
          .string()
          .max(300)
          .refine((k) => !["constructor", "prototype", "__proto__"].includes(k)),
        z.string().max(LIMITS.data).nullable(),
      )
      .refine((v) => Object.keys(v).length <= 600),
  })
  .strict();

let running = 0;
async function generate(req: IncomingMessage, res: ServerResponse, config: Provider | null) {
  if (!config) throw new HttpError(503, "本机尚未配置模型服务，可以切换至端侧模式。");
  const params = generationSchema.parse(await body(req));
  if (running >= 3) throw new HttpError(429, "同时生成的应用较多，请稍后重试。");
  const abort = new AbortController();
  const deadline = generationDeadline(abort.signal);
  const { signal } = deadline;
  res.on("close", () => abort.abort());
  res.writeHead(200, {
    "content-type": "application/x-ndjson; charset=utf-8",
    "cache-control": "no-store",
    "x-accel-buffering": "no",
  });
  res.flushHeaders();
  const emit = async (event: StreamEvent) => {
    if (res.destroyed || res.writableEnded) return;
    if (!res.write(JSON.stringify(event) + "\n")) await once(res, "drain", { signal });
  };
  running++;
  try {
    for await (const text of askProvider(config, params, signal)) {
      signal.throwIfAborted();
      if (text.length) deadline.progress();
      await emit({ type: "delta", text });
    }
    signal.throwIfAborted();
    await emit({ type: "done" });
  } catch (err) {
    if (!abort.signal.aborted)
      await emit({
        type: "error",
        message:
          deadline.message ||
          (err instanceof HttpError
            ? err.message
            : signal.aborted
              ? "模型响应超时，之前的版本不受影响。"
              : "模型服务连接中断，请检查本机服务或切换端侧模式。"),
      });
  } finally {
    deadline.dispose();
    running--;
    if (!res.destroyed) res.end();
  }
}

export function createApi(db: StudioStore, config: Provider | null) {
  return async function api(req: IncomingMessage, res: ServerResponse) {
    const path = req.url!.split("?")[0],
      method = req.method;
    try {
      if (
        req.headers["x-kite-client"] !== "studio" ||
        (req.headers.origin && req.headers.origin !== "http://" + req.headers.host)
      )
        throw new HttpError(403, "此请求不来自本机工作台。");
      if (path === "/api/settings" && method === "GET") {
        return send(res, 200, {
          product: "kite-app-studio",
          version: "1.0.0",
          defaultModel: config?.model ?? "local",
          models: config?.models ?? [],
        });
      }
      if (path === "/api/generate" && method === "POST") return await generate(req, res, config);
      if (path === "/api/backups" && method === "POST") {
        const parsed = backupSchema.safeParse(await body(req, backupLimit));
        if (!parsed.success) throw new HttpError(400, "无效的 Kite 备份，原项目未改动。");
        for (const revision of parsed.data.versions) {
          if (revision.output.type !== "code") continue;
          try {
            checkHTML(revision.output.html);
          } catch {
            throw new HttpError(400, "备份中的源码未通过检查，未导入任何版本。");
          }
        }
        return send(res, 201, db.importCopy(parsed.data));
      }
      if (path === "/api/projects" && method === "GET") return send(res, 200, db.list());
      if (path === "/api/commits" && method === "POST") {
        const input = commitSchema.parse(await body(req));
        return send(res, 200, { updated: db.commit(input) });
      }
      const m = path.match(/^\/api\/projects\/([^/]+)(?:\/(state|archive|backup|review))?$/);
      if (m) {
        const id = idSchema.parse(m[1]);
        if (m[2] === "review" && method === "PATCH")
          return send(res, 200, db.review(id, reviewChangeSchema.parse(await body(req))));
        if (m[2] === "backup" && method === "GET") return send(res, 200, db.backup(id));
        if (m[2] === "state") {
          if (method === "GET") return send(res, 200, db.snapshot(id));
          if (method === "PATCH") {
            const saved = db.updateState(id, patchSchema.parse(await body(req, 8_100_000)));
            return send(res, 200, saved);
          }
        } else if (m[2] === "archive" && method === "PUT") {
          db.archive(id, z.object({ archived: z.boolean() }).parse(await body(req)).archived);
          return send(res, 200, { ok: true });
        } else if (!m[2]) {
          if (method === "GET") return send(res, 200, db.project(id));
          if (method === "PATCH") {
            db.rename(id, renameSchema.parse(await body(req)).name);
            return send(res, 200, { ok: true });
          }
        }
      }
      throw new HttpError(404, "接口不存在。");
    } catch (e) {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) {
        res.end();
        return;
      }
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      if (e instanceof z.ZodError)
        return send(res, 400, { error: "数据格式错误，请检查输入长度或刷新后重试。" });
      console.error("Kite API operation failed", method, e instanceof Error ? e.name : "UnknownError");
      send(res, 500, { error: "本机服务出现错误，请确认磁盘空间并稍后重试。" });
    }
  };
}
