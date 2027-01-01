import { sign, type KeyObject } from "node:crypto";
import { WebSocket } from "ws";
import type { Provider } from "../config";
import { askProvider } from "../agent/provider";
import { generationDeadline } from "../agent/deadline";
import { HttpError } from "../../lib/domain/protocol";
import {
  aliases,
  challengeContext,
  jobSchema,
  limits,
  tokenLimit,
  type Answer,
  type Failure,
  type Job,
  type PublicModel,
} from "./policy";
import type { Quota } from "./quota";

interface ConnectorOptions {
  url: string;
  privateKey: KeyObject;
  provider: Provider;
  quota: Quota;
  expires: number;
  fetcher?: typeof fetch;
  log?: (message: string) => void;
  reconnectMs?: number;
}

// This client never listens for inbound TCP connections. It accepts typed Kite jobs,
// never a URL, provider headers, raw messages, file names to open or tools to run.
export function connect(options: ConnectorOptions) {
  const names = aliases(options.provider.models);
  if (!names.size) throw new Error("未配置允许用于演示的模型。");
  let stopped = false,
    failures = 0,
    socket: WebSocket | undefined,
    next: NodeJS.Timeout | undefined;
  const runs = new Map<string, { visitor: string; ctrl: AbortController }>();
  function open() {
    if (stopped || Date.now() >= options.expires) return;
    const ws = new WebSocket(options.url, {
      handshakeTimeout: 16_000,
      followRedirects: false,
      perMessageDeflate: false,
      maxPayload: limits.input + 4096,
    });
    socket = ws;
    let stage: "challenge" | "signed" | "ready" = "challenge";
    let last = Date.now(),
      lastState = 0,
      available: PublicModel[] = [],
      checking = false;
    const send = (a: Answer) => {
      if (socket === ws && stage === "ready" && ws.readyState === WebSocket.OPEN)
        ws.send(JSON.stringify(a));
    };
    const state = () => {
      lastState = Date.now();
      send({ kind: "state", models: available, full: options.quota.full() });
    };
    async function health() {
      if (checking || stage !== "ready") return;
      checking = true;
      try {
        const res = await (options.fetcher ?? fetch)(options.provider.baseUrl + "/models", {
          headers: options.provider.apiKey ? { Authorization: "Bearer " + options.provider.apiKey } : {},
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        const data = res.ok ? await res.json() : null;
        if (!res.ok) await res.body?.cancel();
        const live = new Set<unknown>(
          Array.isArray(data?.data) ? data.data.map((v: { id?: unknown }) => v?.id) : [],
        );
        available = [...names].filter(([, route]) => live.has(route)).map(([name]) => name);
      } catch {
        available = [];
      } finally {
        checking = false;
      }
      if (socket === ws && !stopped && ws.readyState === WebSocket.OPEN) state();
    }
    async function run(job: Extract<Job, { kind: "run" }>) {
      const { id, visitor, req } = job;
      if (runs.has(id)) return ws.terminate();
      const finish = (error?: Failure) => send({ kind: "end", id, error });
      const model = names.get(req.model);
      if (!available.includes(req.model) || !model || Date.now() >= options.expires)
        return finish("offline");
      if (runs.size >= limits.concurrency || [...runs.values()].some((r) => r.visitor === visitor))
        return finish("busy");
      const deny = options.quota.take(visitor);
      if (deny) {
        finish(deny);
        state();
        return;
      }
      const ctrl = new AbortController();
      runs.set(id, { visitor, ctrl });
      const deadline = generationDeadline(ctrl.signal, {
        first: 120_000,
        idle: 65_000,
        total: limits.timeoutMs,
      });
      let bytes = 0,
        buffer = "",
        flushTimer: NodeJS.Timeout | undefined;
      const flush = () => {
        clearTimeout(flushTimer);
        flushTimer = undefined;
        if (buffer && !deadline.signal.aborted) send({ kind: "data", id, text: buffer });
        buffer = "";
      };
      try {
        for await (const text of askProvider(
          options.provider,
          { ...req, model },
          deadline.signal,
          options.fetcher,
          tokenLimit[req.task],
        )) {
          deadline.signal.throwIfAborted();
          deadline.progress();
          bytes += Buffer.byteLength(text);
          if (bytes > limits.output || ws.bufferedAmount > limits.output) {
            ctrl.abort();
            return finish("length");
          }
          buffer += text;
          if (bytes === Buffer.byteLength(text) || buffer.length >= 1024) flush();
          else flushTimer ??= setTimeout(flush, 80);
        }
        deadline.signal.throwIfAborted();
        flush();
        finish();
      } catch (e) {
        // Never pass through provider or network diagnostics to an anonymous client.
        finish(
          ctrl.signal.aborted
            ? "canceled"
            : deadline.message
              ? "timeout"
              : e instanceof HttpError && e.message.includes("长度")
                ? "length"
                : "upstream",
        );
        if (!ctrl.signal.aborted && !deadline.message) void health();
      } finally {
        clearTimeout(flushTimer);
        deadline.dispose();
        runs.delete(id);
        if (socket === ws && !stopped) state();
      }
    }
    const watch = setInterval(() => {
      if (Date.now() >= options.expires) {
        close();
        return;
      }
      if (Date.now() - last > (stage === "ready" ? 48_000 : 20_000)) {
        ws.terminate();
        return;
      }
      if (stage === "ready" && Date.now() - lastState > 45_000) void health();
    }, 5000);
    ws.on("ping", () => {
      last = Date.now();
    });
    ws.on("error", () => ws.terminate());
    ws.on("close", () => {
      clearInterval(watch);
      if (socket === ws) socket = undefined;
      for (const { ctrl } of runs.values()) ctrl.abort();
      if (!stopped && Date.now() < options.expires) {
        if (!failures) options.log?.("连接中断，正在重连。");
        const wait =
          options.reconnectMs ??
          Math.min(45_000, 1000 * 2 ** Math.min(6, failures++)) + Math.random() * 800;
        next = setTimeout(open, wait);
      }
    });
    ws.on("message", (b, binary) => {
      if (binary || stopped) return ws.terminate();
      last = Date.now();
      const raw = b.toString();
      try {
        if (stage === "challenge") {
          if (
            !raw.startsWith(challengeContext) ||
            !/^[-_a-zA-Z0-9]{43}$/.test(raw.slice(challengeContext.length))
          )
            return ws.terminate();
          const proof = sign(null, Buffer.from(raw), options.privateKey).toString("base64url");
          stage = "signed";
          ws.send(proof);
          return;
        }
        if (stage === "signed") {
          if (raw !== "ready") return ws.terminate();
          stage = "ready";
          failures = 0;
          options.log?.("已连接演示中继。");
          void health();
          return;
        }
        const job = jobSchema.parse(JSON.parse(raw));
        if (job.kind === "stop") runs.get(job.id)?.ctrl.abort();
        else void run(job).catch(() => ws.terminate());
      } catch {
        ws.terminate();
      }
    });
  }
  function close() {
    stopped = true;
    clearTimeout(next);
    for (const { ctrl } of runs.values()) ctrl.abort();
    socket?.terminate();
  }
  open();
  return {
    close,
    get active() {
      return runs.size;
    },
  };
}
