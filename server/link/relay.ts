import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, randomBytes, randomUUID, verify, type KeyObject } from "node:crypto";
import { isIP, SocketAddress } from "node:net";
import { WebSocket, WebSocketServer } from "ws";
import {
  answerSchema,
  challengeContext,
  failureMessages,
  limits,
  requestSchema,
  type PublicModel,
  type Failure,
  type Job,
} from "./policy";

interface Options {
  publicKey: KeyObject;
  site: string;
  // Railway terminates HTTPS and supplies X-Real-IP. Direct connections in tests use the socket.
  railway?: boolean;
  expires: number;
  segmentMs?: number;
  handoffMs?: number;
}
type Current = { socket: WebSocket; models: PublicModel[]; full: boolean; last: number };
type Pending = {
  response: ServerResponse;
  visitor: string;
  size: number;
  timer: NodeJS.Timeout;
  ticket?: string;
  rotate?: NodeJS.Timeout;
  waiting?: { cursor: string; text: string; ended?: { error?: Failure } };
};
function reply(res: ServerResponse, status: number, body: object) {
  if (res.destroyed || res.writableEnded) return;
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(body));
}
function reject(res: ServerResponse, code: Failure, status = 503) {
  reply(res, status, { code, error: failureMessages[code] });
}
function address(req: IncomingMessage, railway: boolean) {
  const raw = railway ? req.headers["x-real-ip"] : req.socket.remoteAddress;
  if (typeof raw !== "string" || !isIP(raw)) return;
  const key = isIP(raw) === 6 ? new SocketAddress({ address: raw, family: "ipv6" }).address : raw;
  const network =
    key.startsWith("::ffff:") && key.includes(".")
      ? key.slice(7)
      : key.includes(":")
        ? expandedPrefix(key)
        : key;
  return createHash("sha256")
    .update("kite:" + network)
    .digest("hex");
}
function expandedPrefix(ip: string) {
  const [a, b] = ip.split("::");
  const l = a ? a.split(":") : [],
    r = b ? b.split(":") : [];
  return [...l, ...Array(Math.max(0, 8 - l.length - r.length)).fill("0"), ...r].slice(0, 4).join(":");
}
function bodyOf(req: IncomingMessage, maximum: number) {
  return new Promise<unknown>((resolve, reject) => {
    let bytes = 0;
    const chunks: Buffer[] = [];
    const fail = () => reject(Error("invalid"));
    req.once("error", fail);
    req.once("aborted", fail);
    req.on("data", (b: Buffer) => {
      bytes += b.length;
      if (bytes > maximum) return fail();
      chunks.push(b);
    });
    req.once("end", () => {
      if (bytes > maximum) return fail();
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        fail();
      }
    });
  });
}
export function createRelay(options: Options) {
  const sockets = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: limits.output * 2,
  });
  let link: Current | undefined;
  const pending = new Map<string, Pending>();
  const tickets = new Map<string, { visitor: string; expires: number }>();
  const openRate = new Map<string, number>();
  const postRate = new Map<string, number>();
  let inFlightBodies = 0;
  function allowed(map: Map<string, number>, key: string, max: number) {
    const n = map.get(key) ?? 0;
    if (n >= max || map.size >= 2048) return false;
    map.set(key, n + 1);
    return true;
  }
  function online() {
    return link &&
      link.socket.readyState === WebSocket.OPEN &&
      link.models.length > 0 &&
      Date.now() < options.expires &&
      Date.now() - link.last < 45_000
      ? link
      : undefined;
  }
  function dispatch(job: Job) {
    if (link?.socket.readyState !== WebSocket.OPEN) return false;
    link.socket.send(JSON.stringify(job));
    return true;
  }
  function end(id: string, error?: Failure, stop = false) {
    const p = pending.get(id);
    if (!p) return;
    if (p.waiting && !stop) {
      // A connector that has completed its last allowed job may disconnect
      // while the browser is opening the next response. Keep that result.
      p.waiting.ended ??= { error };
      clearTimeout(p.timer);
      return;
    }
    pending.delete(id);
    clearTimeout(p.timer);
    clearTimeout(p.rotate);
    if (stop && !p.waiting?.ended) dispatch({ kind: "stop", id });
    if (p.response.destroyed || p.response.writableEnded) return;
    if (error && !p.response.headersSent)
      return reject(
        p.response,
        error,
        error === "limited" || error === "exhausted" || error === "busy" ? 429 : 503,
      );
    p.response.end(
      JSON.stringify(
        error ? { type: "error", message: failureMessages[error], code: error } : { type: "done" },
      ) + "\n",
    );
  }
  function writeDelta(id: string, p: Pending, text: string) {
    if (p.waiting) {
      p.waiting.text += text;
      return;
    }
    const frame = JSON.stringify({ type: "delta", text }) + "\n";
    if (!p.response.write(frame) && p.response.writableLength > limits.output + Buffer.byteLength(frame))
      end(id, "canceled", true);
  }
  // Split long HTTP responses at record boundaries. The same upstream job stays
  // alive, with at most one short handoff buffer inside its existing byte cap.
  function attach(id: string, p: Pending, res: ServerResponse) {
    const waiting = p.waiting;
    p.waiting = undefined;
    p.response = res;
    clearTimeout(p.rotate);
    res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
    res.setHeader("x-accel-buffering", "no");
    res.once("close", () => {
      if (p.response === res && !res.writableEnded) end(id, "canceled", true);
    });
    if (waiting?.text) writeDelta(id, p, waiting.text);
    if (waiting?.ended) return end(id, waiting.ended.error);
    if (!p.ticket || !pending.has(id)) return;
    p.rotate = setTimeout(() => {
      if (res.destroyed || res.writableEnded) return end(id, "canceled", true);
      const cursor = randomBytes(24).toString("base64url");
      p.waiting = { cursor, text: "" };
      p.rotate = setTimeout(() => end(id, "canceled", true), options.handoffMs ?? 15_000);
      res.end(JSON.stringify({ type: "next", cursor }) + "\n");
    }, options.segmentMs ?? 30_000);
  }
  function lost(socket: WebSocket) {
    if (link?.socket !== socket) return;
    link = undefined;
    for (const id of pending.keys()) end(id, "offline");
  }
  sockets.on("connection", (socket) => {
    const challenge = challengeContext + randomBytes(32).toString("base64url");
    const timer = setTimeout(() => socket.terminate(), 5000);
    socket.on("error", () => socket.terminate());
    socket.once("close", () => {
      clearTimeout(timer);
      lost(socket);
    });
    socket.on("pong", () => {
      if (link?.socket === socket) link.last = Date.now();
    });
    socket.send(challenge);
    socket.on("message", (raw, binary) => {
      if (binary) return socket.terminate();
      const msg = raw.toString();
      if (link?.socket !== socket) {
        if (
          link ||
          !/^[-_a-zA-Z0-9]{86}$/.test(msg) ||
          !verify(null, Buffer.from(challenge), options.publicKey, Buffer.from(msg, "base64url"))
        )
          return socket.terminate();
        clearTimeout(timer);
        link = { socket, models: [], full: false, last: Date.now() };
        socket.send("ready");
        return;
      }
      try {
        const a = answerSchema.parse(JSON.parse(msg));
        link.last = Date.now();
        if (a.kind === "state") {
          link.models = a.models;
          link.full = a.full;
          return;
        }
        if (a.kind === "end") return end(a.id, a.error);
        const p = pending.get(a.id);
        if (!p || p.waiting?.ended) return;
        p.size += Buffer.byteLength(a.text);
        if (p.size > limits.output) return end(a.id, "length", true);
        writeDelta(a.id, p, a.text);
      } catch {
        socket.terminate();
      }
    });
  });
  const heartbeat = setInterval(() => {
    if (link) {
      if (Date.now() >= options.expires || Date.now() - link.last > 45_000) link.socket.terminate();
      else if (link.socket.readyState === WebSocket.OPEN) link.socket.ping();
    }
    for (const [token, t] of tickets) if (t.expires <= Date.now()) tickets.delete(token);
  }, 15_000).unref();
  const reset = setInterval(() => {
    openRate.clear();
    postRate.clear();
  }, 60_000).unref();
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    if (req.method === "GET" && req.url === "/healthz") return reply(res, 200, { ok: true });
    res.setHeader("vary", "Origin");
    if (req.headers.origin !== options.site) return reply(res, 403, { error: "访问来源不匹配。" });
    res.setHeader("access-control-allow-origin", options.site);
    if (!["/status", "/session", "/generate", "/continue"].includes(req.url ?? ""))
      return reply(res, 404, { error: "未找到。" });
    if (req.method === "OPTIONS") {
      res
        .writeHead(204, {
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "accept, content-type, x-kite-demo",
          "access-control-max-age": "600",
        })
        .end();
      return;
    }
    const current = online();
    if (req.method === "GET" && req.url === "/status")
      return reply(res, 200, {
        models: current && !current.full ? current.models : [],
        state: current?.full ? "exhausted" : current ? "online" : "offline",
      });
    if (req.method !== "POST" || !["/session", "/generate", "/continue"].includes(req.url!))
      return reply(res, 405, { error: "不支持此请求。" });
    if (req.url !== "/continue") {
      if (!current) return reject(res, "offline");
      if (current.full) return reject(res, "exhausted", 429);
    }
    const visitor = address(req, !!options.railway);
    const token = req.headers["x-kite-demo"];
    if (
      !visitor ||
      typeof token !== "string" ||
      req.headers["content-type"] !== "application/json" ||
      req.headers["content-encoding"]
    )
      return reject(res, "invalid", 403);
    if (req.url === "/session") {
      if (
        token !== "consent-v1" ||
        req.headers["transfer-encoding"] ||
        Number(req.headers["content-length"] ?? 0) !== 0
      )
        return reject(res, "invalid", 403);
      if (!allowed(openRate, visitor, 10) || tickets.size >= 1024) return reject(res, "busy", 429);
      const key = randomBytes(24).toString("base64url");
      tickets.set(key, { visitor, expires: Date.now() + 30 * 60_000 });
      return reply(res, 200, { ticket: key, models: current!.models });
    }
    const auth = tickets.get(token);
    if (!auth || auth.visitor !== visitor || auth.expires <= Date.now())
      return reply(res, 401, { error: "请重新启用智能模式。" });
    if (!allowed(postRate, visitor, 18) || inFlightBodies >= 8) return reject(res, "busy", 429);
    const maximum = req.url === "/continue" ? 64 : limits.input;
    if (Number(req.headers["content-length"] ?? 0) > maximum) return reject(res, "invalid", 413);
    inFlightBodies++;
    let data: unknown;
    try {
      data = await bodyOf(req, maximum);
    } catch {
      return reject(res, "invalid", 400);
    } finally {
      inFlightBodies--;
    }
    if (res.destroyed) return;
    if (req.url === "/continue") {
      if (typeof data !== "string" || !/^[\w-]{32}$/.test(data)) return reject(res, "invalid", 400);
      for (const [id, p] of pending) {
        if (p.ticket === token && p.visitor === visitor && p.waiting?.cursor === data)
          return attach(id, p, res);
      }
      return reject(res, "canceled", 409);
    }
    const parsed = requestSchema.safeParse(data);
    if (!current || current !== online()) return reject(res, "offline");
    if (!parsed.success || !current.models.includes(parsed.data.model))
      return reject(res, "invalid", 400);
    if (pending.size >= limits.concurrency || [...pending.values()].some((p) => p.visitor === visitor))
      return reject(res, "busy", 429);
    const id = randomUUID();
    const p: Pending = {
      visitor,
      response: res,
      ticket: req.headers.accept === "application/x-kite-segments" ? token : undefined,
      size: 0,
      timer: setTimeout(() => end(id, "timeout", true), limits.timeoutMs + 3000),
    };
    pending.set(id, p);
    attach(id, p, res);
    if (!dispatch({ kind: "run", visitor, id, req: parsed.data })) end(id, "offline");
  }
  const server = createServer(
    { headersTimeout: 10_000, requestTimeout: 18_000, maxHeaderSize: 8192 },
    (req, res) => {
      handle(req, res).catch(() => {
        if (!res.headersSent) reject(res, "offline");
        else res.destroy();
      });
    },
  );
  server.maxConnections = 120;
  server.on("upgrade", (req, socket, head) => {
    if (
      req.url !== "/link" ||
      req.headers.origin ||
      sockets.clients.size >= 6 ||
      link ||
      Date.now() >= options.expires
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws));
  });
  return {
    server,
    close() {
      clearInterval(reset);
      clearInterval(heartbeat);
      for (const id of pending.keys()) end(id, "offline", true);
      for (const ws of sockets.clients) ws.terminate();
      sockets.close();
      server.close();
      server.closeAllConnections();
    },
  };
}
