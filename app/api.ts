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

import { HttpError as APIError } from "../lib/domain/protocol";
import { browserDemo } from "./mode";
import { trial } from "./trial";
import { createBrowserStore } from "./browserStore";
export { APIError };
import type { Summary } from "../server/store";
import {
  parseReview,
  parseExplanation,
  followUpPrompt,
  type Exchange,
  type CodeReview,
} from "../lib/agent/review";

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

const serverApi = {
  settings: () => request<Settings>("settings"),
  list: () => request<Summary[]>("projects"),
  project: (id: string) => request<Project>("projects/" + id),
  backup: (id: string) => request<ProjectBackup>("projects/" + id + "/backup"),
  importCopy: (doc: ProjectBackup) => request<{ id: string; name: string }>("backups", "POST", doc),
  commit: (body: Commit) => request<{ updated: number }>("commits", "POST", body),
  archive: (id: string, archived: boolean) =>
    request<unknown>("projects/" + id + "/archive", "PUT", { archived }),
  rename: (id: string, name: string) => request<unknown>("projects/" + id, "PATCH", { name }),
  state: (id: string) => request<Snapshot>("projects/" + id + "/state"),
  review: (id: string, change: ReviewChange) =>
    request<string[]>("projects/" + id + "/review", "PATCH", change),
  update: (id: string, body: StateUpdate, keep = false) =>
    request<{ version: number }>("projects/" + id + "/state", "PATCH", body, keep),
};

export const api: typeof serverApi = browserDemo ? createBrowserStore() : serverApi;

export async function generateStream(
  req: ModelRequest,
  signal: AbortSignal,
  onDelta: (text: string) => void,
) {
  if (browserDemo && !trial) throw new Error("在线试玩版使用端侧模式，未连接远程模型。");
  const res = browserDemo
    ? await trial!.generate(req, signal)
    : await checked("generate", { method: "POST", body: JSON.stringify(req), signal });
  if (!res.body) throw new Error("浏览器不支持流式响应。");
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let data = "",
    buf = "",
    receivedEnd = false;
  try {
    for (;;) {
      const { done, value } = await reader.read().catch((e: unknown) => {
        if (trial && !signal.aborted && e instanceof TypeError) throw trial.fail("offline");
        throw e;
      });
      buf += decoder.decode(value, { stream: !done });
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const s of lines) {
        if (!s.trim()) continue;
        const evt: StreamEvent = JSON.parse(s);
        if (evt.type === "error") {
          if (trial && "code" in evt && typeof evt.code === "string") throw trial.fail(evt.code);
          throw new Error(evt.message);
        }
        if (evt.type === "done") {
          receivedEnd = true;
          continue;
        }
        if (receivedEnd) throw Error("模型返回了异常的结束标记。");
        data += evt.text;
        onDelta(data);
      }
      if (done) {
        if (receivedEnd && !buf.trim()) return data;
        break;
      }
    }
    throw new Error("与模型的连接中断，未保存不完整的版本。");
  } finally {
    if (!receivedEnd) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export async function explainSource(
  source: string,
  model: string,
  signal: AbortSignal,
  question: string,
  previous?: Exchange,
) {
  if (!model || model === "auto" || model === "local" || !question.trim())
    throw Error("请先输入问题并选择模型。");
  const raw = await generateStream(
    {
      task: "explain",
      model,
      prompt: followUpPrompt(question.trim(), previous),
      style: "auto",
      previous: source,
    },
    signal,
    () => {},
  );
  try {
    return parseExplanation(raw, source);
  } catch {
    throw Error("模型未返回完整的回答，请重试或换一个模型。");
  }
}

export async function reviewSource(
  source: string,
  model: string,
  signal: AbortSignal,
  focus = "",
): Promise<CodeReview> {
  if (!model || model === "auto" || model === "local") throw Error("请选择一个可审查源码的模型。");
  const raw = await generateStream(
    {
      task: "review",
      model,
      prompt: focus.trim() || "审查当前源码，给出有源码证据的问题和可验证的修复建议。",
      style: "auto",
      previous: source,
    },
    signal,
    () => {},
  );
  try {
    return parseReview(raw, source);
  } catch {
    throw Error("未收到完整的审查报告。请重试或换一个模型。");
  }
}
