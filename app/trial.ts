import type { ModelRequest } from "../lib/domain/protocol";
import { demoRelay } from "./mode";

export type Availability = "checking" | "online" | "offline" | "limited" | "exhausted";
const messages: Record<string, string> = {
  offline: "智能服务暂时离线，已切至端侧模式。已有版本保留。",
  expired: "本次授权已结束，已切至端侧模式。可重新启用智能模式。",
  limited: "此网络地址的智能体验额度已用完，已切至端侧模式。",
  exhausted: "本站智能体验额度已用完，已切至端侧模式。",
  busy: "模型正在处理其他请求，请稍后重试或切换端侧模式。",
  invalid: "在线输入超过限制，请精简表格或源码后重试。",
  timeout: "模型响应超时，旧版本已保留。请精简需求或改用端侧模式。",
  length: "输出达到线上上限，请将修改拆成几步。",
  upstream: "模型未能完成本次请求，请重试或换一个模型。",
};
export class TrialClient {
  private ticket = "";
  private until = 0;
  private models: string[] = [];
  private notify?: (message: string, state: Availability) => void;
  constructor(
    private readonly origin: string,
    // A browser's native fetch requires its Window receiver. Do not invoke it
    // as a method on this client (Node's implementation ignores that mistake).
    private readonly fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init),
  ) {}
  onLost(fn?: (message: string, state: Availability) => void) {
    this.notify = fn;
  }
  disconnect() {
    this.ticket = "";
    this.models = [];
    this.until = 0;
  }
  get remainingMs() {
    return Math.max(0, this.until - Date.now());
  }
  checkExpiry() {
    if (this.ticket && this.remainingMs === 0) this.fail("expired");
  }
  private async call(path: string, signal: AbortSignal, ticket?: string, body?: string) {
    return this.fetcher(this.origin + path, {
      method: ticket ? "POST" : "GET",
      mode: "cors",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "strict-origin-when-cross-origin",
      signal,
      headers: ticket
        ? {
            "content-type": "application/json",
            "x-kite-demo": ticket,
            ...(path === "/generate" ? { accept: "application/x-kite-segments" } : {}),
          }
        : undefined,
      body,
    });
  }
  private async handshake(path: "/status" | "/session", signal: AbortSignal) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(path === "/status" ? 9000 : 14000)]);
    const request = () => this.call(path, deadline, path === "/session" ? "consent-v1" : undefined);
    try {
      return await request();
    } catch (e) {
      deadline.throwIfAborted();
      // Only repeat the empty handshake, never a prompt or generation.
      if (!(e instanceof TypeError)) throw e;
      return request();
    }
  }
  async status(signal: AbortSignal): Promise<Availability> {
    try {
      const r = await this.handshake("/status", signal);
      if (!r.ok) return "offline";
      const data = await r.json();
      return data?.state === "online" || data?.state === "exhausted" ? data.state : "offline";
    } catch {
      return "offline";
    }
  }
  async enable(signal: AbortSignal) {
    let r: Response;
    try {
      r = await this.handshake("/session", signal);
    } catch (e) {
      signal.throwIfAborted();
      if (e instanceof Error && e.name === "TimeoutError")
        throw Error("连接超时，请重试或继续使用端侧模式。");
      throw Error("无法连接智能服务，请检查网络或浏览器的站点访问限制。仍可用端侧模式。");
    }
    const data = await r.json().catch(() => null);
    signal.throwIfAborted();
    if (!r.ok) throw Error(Object.hasOwn(messages, data?.code) ? messages[data.code] : messages.offline);
    if (
      typeof data?.ticket !== "string" ||
      !/^[\w-]{32}$/.test(data.ticket) ||
      !Array.isArray(data.models) ||
      !data.models.length ||
      data.models.length > 5 ||
      !data.models.every(
        (m: unknown) =>
          typeof m === "string" && /^[a-z0-9.-]{1,60}$/.test(m) && m !== "local" && m !== "auto",
      )
    )
      throw Error("没有可用的在线模型，请使用端侧模式。");
    this.ticket = data.ticket;
    this.until = Date.now() + 30 * 60_000;
    this.models = data.models;
    return [...this.models];
  }
  fail(code: string) {
    const message = Object.hasOwn(messages, code) ? messages[code] : messages.upstream;
    if (["limited", "exhausted", "offline", "expired"].includes(code)) {
      this.disconnect();
      this.notify?.(message, code === "limited" || code === "exhausted" ? code : "offline");
    }
    return Error(message);
  }
  async next(cursor: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!this.ticket || !this.remainingMs) throw this.fail("expired");
    if (!/^[\w-]{32}$/.test(cursor)) throw Error("无效的模型响应标记。");
    const res = await this.request("/continue", JSON.stringify(cursor), signal, 45_000);
    if (!res.body) throw Error("未收到后续输出。");
    return res.body;
  }
  async generate(req: ModelRequest, signal: AbortSignal) {
    signal.throwIfAborted();
    if (!this.ticket || !this.remainingMs) throw this.fail("expired");
    if (!this.models.includes(req.model) || !req.task) throw Error("该模式当前不可用，请重新选择。");
    const payload = JSON.stringify(req);
    if (new TextEncoder().encode(payload).length > 128 * 1024) throw this.fail("invalid");
    return this.request("/generate", payload, signal, 135_000);
  }
  private async request(
    path: "/continue" | "/generate",
    payload: string,
    signal: AbortSignal,
    timeout: number,
  ) {
    let res: Response;
    const pending = new AbortController();
    const timer = setTimeout(() => pending.abort(), timeout);
    try {
      res = await this.call(path, AbortSignal.any([signal, pending.signal]), this.ticket, payload);
    } catch (e) {
      if (signal.aborted) throw e;
      if (pending.signal.aborted) throw this.fail("timeout");
      throw this.fail("offline");
    } finally {
      clearTimeout(timer);
    }
    if (res.status === 401) throw this.fail("expired");
    if (path === "/continue" && res.status === 409) throw Error("接收后续输出超时，未保存不完整的版本。");
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw this.fail(data?.code ?? "offline");
    }
    return res;
  }
}
export const trial = demoRelay ? new TrialClient(demoRelay) : undefined;
