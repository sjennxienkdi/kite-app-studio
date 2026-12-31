import type { Project } from "../lib/domain/blueprint";
import type {
  Commit,
  ModelRequest,
  Settings,
  StreamEvent,
  Snapshot,
  StateUpdate,
  ProjectBackup,
  ReviewChange,
} from "../lib/domain/protocol";

export class APIError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
import type { Summary } from "../server/store";

const headers = { "x-kite-client": "studio", "content-type": "application/json" };
async function checked(url: string, init: RequestInit) {
  let res: Response;
  try {
    res = await fetch("/api/" + url, { ...init, headers, cache: "no-store" });
  } catch (e) {
    if (init.signal?.aborted) throw e;
    throw new Error("没有连上本机服务，请确认 Kite 正在运行。");
  }
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new APIError(res.status, data?.error || "请求未完成（" + res.status + "）。");
  }
  return res;
}

async function request<T>(url: string, method = "GET", body?: unknown, keepalive = false): Promise<T> {
  const res = await checked(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  });
  return res.json();
}

export const api = {
  settings: () => request<Settings>("settings"),
  list: () => request<Summary[]>("projects"),
  project: (id: string) => request<Project>("projects/" + id),
  backup: (id: string) => request<ProjectBackup>("projects/" + id + "/backup"),
  importCopy: (doc: ProjectBackup) => request<{ id: string; name: string }>("backups", "POST", doc),
  commit: (body: Commit) => request<{ updated: number }>("commits", "POST", body),
  archive: (id: string, archived: boolean) => request("projects/" + id + "/archive", "PUT", { archived }),
  rename: (id: string, name: string) => request("projects/" + id, "PATCH", { name }),
  state: (id: string) => request<Snapshot>("projects/" + id + "/state"),
  review: (id: string, change: ReviewChange) =>
    request<string[]>("projects/" + id + "/review", "PATCH", change),
  update: (id: string, body: StateUpdate, keep = false) =>
    request<{ version: number }>("projects/" + id + "/state", "PATCH", body, keep),
};

export async function generateStream(
  req: ModelRequest,
  signal: AbortSignal,
  onDelta: (text: string) => void,
) {
  const res = await checked("generate", { method: "POST", body: JSON.stringify(req), signal });
  if (!res.body) throw new Error("浏览器不支持流式响应。");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let data = "",
    buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buf += decoder.decode(value, { stream: !done });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const s of lines) {
        if (!s.trim()) continue;
        const evt: StreamEvent = JSON.parse(s);
        if (evt.type === "error") throw new Error(evt.message);
        if (evt.type === "done") return data;
        data += evt.text;
        onDelta(data);
      }
      if (done) break;
    }
    throw new Error("与模型的连接中断，未保存不完整的版本。");
  } finally {
    await reader.cancel().catch(() => {});
  }
}
