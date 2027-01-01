import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { WebSocket } from "ws";
import { createRelay } from "../server/link/relay";
import { connect } from "../server/link/connector";
import { Quota } from "../server/link/quota";
import { aliases, limits, tokenLimit } from "../server/link/policy";
import { TrialClient } from "../app/trial";
import { readModelStream } from "../app/modelStream";
import { setTimeout as pause } from "node:timers/promises";
const site = "https://studio.example";
const model = "gpt-6.2-sol";
const baseUrl = "http://provider.invalid/v1";
const localName = "private-route/" + model;
const prompt = { task: "code", prompt: "做一个灯光开关", model, style: "auto" } as const;
const sig = () => generateKeyPairSync("ed25519");
const headers = { origin: site, "content-type": "application/json", "x-kite-demo": "consent-v1" };
const fakeToken = randomBytes(24).toString("hex");
// A configured alias may be temporarily missing from the gateway's live model list.
const provider = {
  baseUrl,
  model: localName,
  apiKey: fakeToken,
  models: [localName, "hidden-account", "kimi-k3.1-pro"],
};

test("Browser handshakes and model requests preserve the native fetch receiver", async (t) => {
  const calls: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
      if (this !== globalThis) throw new TypeError("Illegal invocation");
      const path = new URL(String(input)).pathname;
      calls.push(path);
      assert.equal(init?.mode, "cors");
      if (path === "/status") return Promise.resolve(Response.json({ state: "online" }));
      if (path === "/session")
        return Promise.resolve(Response.json({ models: [model], ticket: "s".repeat(32) }));
      return Promise.resolve(new Response("ok"));
    },
  );
  const c = new TrialClient(site);
  const signal = new AbortController().signal;
  assert.equal(await c.status(signal), "online");
  assert.deepEqual(await c.enable(signal), [model]);
  assert.equal(await (await c.generate(prompt, signal)).text(), "ok");
  assert.deepEqual(calls, ["/status", "/session", "/generate"]);
});

test("Only an empty handshake can be retried on network failure. Never replay a model request", async () => {
  const log: string[] = [];
  const c = new TrialClient(site, async (input) => {
    log.push(new URL(String(input)).pathname);
    if (log.length === 2) return Response.json({ models: [model], ticket: "s".repeat(32) });
    throw TypeError("Network error");
  });
  const signal = new AbortController().signal;
  await c.enable(signal);
  await assert.rejects(c.generate(prompt, signal), /离线/);
  assert.deepEqual(log, ["/session", "/session", "/generate"]);
  await assert.rejects(c.enable(signal), /检查网络/);
  const slow = new TrialClient(site, async () => {
    throw new DOMException("Timeout", "TimeoutError");
  });
  await assert.rejects(slow.enable(signal), /超时/);
});

test("A hidden tab returning after thirty minutes and manual disconnect both forget consent", async (t) => {
  let now = 100;
  t.mock.method(Date, "now", () => now);
  const c = new TrialClient(site, async () => Response.json({ models: [model], ticket: "s".repeat(32) }));
  let lost = 0;
  c.onLost(() => lost++);
  const signal = new AbortController().signal;
  await c.enable(signal);
  assert.equal(c.remainingMs, 1_800_000);
  now += 1_800_000;
  c.checkExpiry();
  c.checkExpiry();
  assert.equal(lost, 1);
  await c.enable(signal);
  c.disconnect();
  assert.equal(c.remainingMs, 0);
  await assert.rejects(c.generate(prompt, signal), /授权/);
});

async function harness(
  t: TestContext,
  reply?: (init: RequestInit) => Response | Promise<Response>,
  railway = false,
  timing: { segmentMs?: number; handoffMs?: number } = {},
) {
  const { publicKey, privateKey } = sig();
  const quota = new Quota(":memory:");
  const expires = Date.now() + 60_000;
  const relay = createRelay({ site, publicKey, railway, expires, ...timing });
  relay.server.listen(0, "127.0.0.1");
  await once(relay.server, "listening");
  const url = "http://127.0.0.1:" + (relay.server.address() as AddressInfo).port;
  const ws = url.replace(/^http:/, "ws:") + "/link";
  const calls: { url: string; init: RequestInit }[] = [];
  const open = (key = privateKey) =>
    connect({
      url: ws,
      privateKey: key,
      provider,
      expires,
      quota,
      reconnectMs: 5000,
      fetcher: async (url, init = {}) => {
        if (url === baseUrl + "/models") return Response.json({ data: [{ id: localName }] });
        calls.push({ url: String(url), init });
        if (reply) return reply(init);
        return new Response('data: {"choices":[{"delta":{"content":"有效代码"}}]}\n\ndata: [DONE]\n\n', {
          headers: { "content-type": "text/event-stream" },
        });
      },
    });
  const active: ReturnType<typeof open>[] = [];
  const start = (key?: typeof privateKey) => {
    const client = open(key);
    active.push(client);
    return client;
  };
  const get = async (path: string, opts: RequestInit = {}) =>
    fetch(url + path, { headers: { origin: site }, ...opts });
  const state = async () => await (await get("/status")).json();
  async function ready(want = "online") {
    for (let i = 0; i < 120; i++) {
      const data = await state();
      if (data.state === want) return data;
      await pause(10);
    }
    assert.fail("Expected " + want);
  }
  const session = async (extra: Record<string, string> = {}) =>
    (await (await get("/session", { method: "POST", headers: { ...headers, ...extra } })).json())
      .ticket as string;
  const send = (
    ticket: string,
    body: unknown = prompt,
    extra: Record<string, string> = {},
    signal?: AbortSignal,
  ) =>
    get("/generate", {
      method: "POST",
      headers: { ...headers, "x-kite-demo": ticket, ...extra },
      body: JSON.stringify(body),
      signal,
    });
  t.after(() => {
    active.forEach((c) => c.close());
    relay.close();
    quota.close();
  });
  return { get, start, session, send, state, ready, ws, calls, quota, url };
}
test("Hosted mode requires consent in each page and returns to local mode without resending", async (t) => {
  const h = await harness(t);
  const calls: string[] = [];
  const client = new TrialClient(h.url, async (url, init) => {
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.redirect, "error");
    const headers = new Headers(init?.headers);
    headers.set("origin", site);
    calls.push(new URL(String(url)).pathname);
    return fetch(url, { ...init, headers });
  });
  const signal = new AbortController().signal;
  assert.equal(await client.status(signal), "offline");
  const c = h.start();
  await h.ready();
  assert.equal(await client.status(signal), "online");
  await assert.rejects(client.generate(prompt, signal), /授权/);
  assert.deepEqual(calls, ["/status", "/status"]);
  assert.deepEqual(await client.enable(signal), [model]);
  assert.equal(h.calls.length, 0);
  await assert.rejects(client.generate({ ...prompt, model: "auto" }, signal), /选择/);
  await assert.rejects(
    client.generate({ ...prompt, previous: "灯".repeat(limits.input / 2) }, signal),
    /精简/,
  );
  const res = await client.generate(prompt, signal);
  assert.match(await res.text(), /有效代码/);
  c.close();
  await h.ready("offline");
  let lost = "";
  client.onLost((_message, state) => (lost = state));
  await assert.rejects(client.generate(prompt, signal), /离线/);
  assert.equal(lost, "offline");
  await assert.rejects(client.generate(prompt, signal), /授权/);
  assert.equal(calls.filter((x) => x === "/generate").length, 2);
  assert.equal(h.calls.length, 1);
});
test("A shared exhausted grant cannot be reopened in a fresh browser", async (t) => {
  const h = await harness(t);
  for (let i = 0; i < limits.daily; i++) h.quota.take("id" + i);
  h.start();
  await h.ready("exhausted");
  const r = await h.get("/session", { method: "POST", headers });
  assert.equal(r.status, 429);
  assert.equal((await r.json()).code, "exhausted");
  assert.equal(h.calls.length, 0);
});

function heldStream() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const bytes = (s: string) => new TextEncoder().encode(s);
  const response = new Response(
    new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
    }),
    { headers: { "content-type": "text/event-stream" } },
  );
  return {
    response,
    write(text: string) {
      controller.enqueue(
        bytes("data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\n"),
      );
    },
    finish() {
      controller.enqueue(bytes("data: [DONE]\n\n"));
      controller.close();
    },
  };
}
const segmented = { accept: "application/x-kite-segments" };

test("A long hosted output crosses multiple HTTP responses with one upstream call and one debit", async (t) => {
  const source = heldStream();
  const h = await harness(t, () => source.response, false, { segmentMs: 75, handoffMs: 5000 });
  const initial = "a".repeat(7683),
    middle = "中文📚".repeat(4000),
    final = "</script></html>";
  source.write(initial);
  h.start();
  await h.ready();
  const paths: string[] = [];
  let more = 0;
  const c = new TrialClient(h.url, async (input, init) => {
    const path = new URL(String(input)).pathname;
    const extra = new Headers(init?.headers);
    extra.set("origin", site);
    paths.push(path);
    if (path === "/continue") {
      assert.match(String(init?.body), /^"[\w-]{32}"$/);
      more++;
      if (more === 1) source.write(middle);
      if (more === 2) {
        source.write(final);
        source.finish();
      }
    }
    return fetch(input, { ...init, headers: extra });
  });
  const signal = AbortSignal.timeout(8000);
  await c.enable(signal);
  const body = (await c.generate(prompt, signal)).body!;
  const sizes: number[] = [];
  const answer = await readModelStream(body, signal, (s) => sizes.push(s.length), c);
  assert.equal(answer === initial + middle + final, true);
  assert.equal(sizes[0], initial.length);
  assert.equal(sizes.at(-1), answer.length);
  assert.deepEqual(paths.slice(0, 4), ["/session", "/generate", "/continue", "/continue"]);
  assert.equal(paths.filter((p) => p === "/generate").length, 1);
  assert.equal(h.calls.length, 1);
  assert.equal(h.quota.usage().total, 1);
});

test("A completed handoff is single-use, session bound and readable at the quota boundary", async (t) => {
  const source = heldStream();
  const h = await harness(t, () => source.response, false, { segmentMs: 60, handoffMs: 5000 });
  for (let i = 1; i < limits.daily; i++) h.quota.take("other" + i);
  const connector = h.start();
  await h.ready();
  const ticket = await h.session(),
    another = await h.session();
  const first = await h.send(ticket, prompt, segmented);
  const marker = await first.json();
  assert.equal(marker.type, "next");
  const resume = (key: string, cursor: unknown = marker.cursor) =>
    h.get("/continue", {
      method: "POST",
      headers: { ...headers, "x-kite-demo": key },
      body: JSON.stringify(cursor),
    });
  assert.equal((await resume(another)).status, 409);
  assert.equal((await resume(ticket, {})).status, 400);
  assert.equal((await resume(ticket, "a".repeat(100))).status, 413);
  source.write("最后一段");
  source.finish();
  await h.ready("exhausted");
  assert.equal((await h.send(ticket)).status, 429);
  connector.close();
  await h.ready("offline");
  const result = await resume(ticket);
  assert.equal(result.status, 200);
  assert.deepEqual(
    (await result.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
    [{ type: "delta", text: "最后一段" }, { type: "done" }],
  );
  assert.equal((await resume(ticket)).status, 409);
  assert.equal(h.calls.length, 1);
  assert.equal(h.quota.usage().total, limits.daily);
});

test("An abandoned response handoff stops the model without replay", async (t) => {
  let stopped = false;
  const h = await harness(
    t,
    (init) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener(
          "abort",
          () => {
            stopped = true;
            reject(Error("stopped"));
          },
          { once: true },
        );
      }),
    false,
    { segmentMs: 70, handoffMs: 100 },
  );
  h.start();
  await h.ready();
  const ticket = await h.session();
  const marker = await (await h.send(ticket, prompt, segmented)).json();
  assert.equal(marker.type, "next");
  for (let i = 0; i < 200 && !stopped; i++) await pause(10);
  assert.equal(stopped, true);
  const late = await h.get("/continue", {
    method: "POST",
    headers: { ...headers, "x-kite-demo": ticket },
    body: JSON.stringify(marker.cursor),
  });
  assert.equal(late.status, 409);
  assert.equal(h.calls.length, 1);
});
test("A relay session cannot access a project, and a partial model stream is never reported as done", async (t) => {
  const h = await harness(
    t,
    () =>
      new Response('data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', {
        headers: { "content-type": "text/event-stream" },
      }),
  );
  h.start();
  await h.ready();
  const ticket = await h.session();
  const res = await h.send(ticket);
  const events = (await res.text())
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  assert.equal(events[0].text, "partial");
  assert.equal(events.at(-1).type, "error");
  const forbidden = await h.get("/api/projects", { headers: { ...headers, "x-kite-demo": ticket } });
  assert.equal(forbidden.status, 404);
});
test("Connection loss in flight stops the original job and does not replay it", async (t) => {
  let release!: () => void;
  const started = new Promise<void>((resolve) => (release = resolve));
  let canceled = false;
  const h = await harness(
    t,
    (init) =>
      new Promise((_ok, bad) => {
        init.signal!.addEventListener(
          "abort",
          () => {
            canceled = true;
            bad(Error("offline"));
          },
          { once: true },
        );
        release();
      }),
  );
  const c = h.start();
  await h.ready();
  const response = h.send(await h.session());
  await started;
  c.close();
  const res = await response;
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "offline");
  await h.ready("offline");
  h.start();
  await h.ready();
  assert.ok(canceled);
  assert.equal(h.calls.length, 1);
});
test("Link keeps the provider, private model route and key on the connector", async (t) => {
  const h = await harness(t);
  assert.deepEqual(await h.state(), { models: [], state: "offline" });
  const link = h.start();
  assert.deepEqual(await h.ready(), { models: [model], state: "online" });
  const ticket = await h.session();
  assert.match(ticket, /^[A-Za-z0-9_-]{32}$/);
  const res = await h.send(ticket);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), site);
  assert.equal(res.headers.get("cache-control"), "no-store");
  const text = await res.text();
  assert.deepEqual(
    text
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l)),
    [{ type: "delta", text: "有效代码" }, { type: "done" }],
  );
  assert.ok(!text.includes(fakeToken) && !text.includes("private-route"));
  assert.equal(h.calls.length, 1);
  const [{ url, init }] = h.calls;
  assert.equal(url, baseUrl + "/chat/completions");
  const data = JSON.parse(String(init.body));
  assert.equal(data.max_tokens, tokenLimit.code);
  assert.equal(data.model, localName);
  assert.equal(data.stream, true);
  assert.equal(data.messages[0].role, "system");
  assert.ok(!JSON.stringify(data).includes(fakeToken));
  assert.equal(new Headers(init.headers).get("authorization"), "Bearer " + fakeToken);
  link.close();
  await h.ready("offline");
  assert.equal((await h.send(ticket)).status, 503);
  assert.equal(h.calls.length, 1);
});
test("Link rejects unknown origins, stale signatures, unexpected fields, oversized inputs and arbitrary destinations", async (t) => {
  const h = await harness(t);
  const untrusted = new WebSocket(h.ws);
  const [first] = await once(untrusted, "message");
  assert.ok(first);
  untrusted.send(randomBytes(64).toString("base64url"));
  await once(untrusted, "close");
  assert.equal((await h.state()).state, "offline");
  assert.equal((await h.get("/api/projects")).status, 404);
  assert.equal((await h.get("/api/settings")).status, 404);
  assert.equal((await h.get("/status", { headers: { origin: "null" } })).status, 403);
  assert.equal(
    (await h.get("/session", { method: "OPTIONS", headers: { origin: "https://other.example" } })).status,
    403,
  );
  const cors = await h.get("/generate", { method: "OPTIONS" });
  assert.equal(cors.status, 204);
  assert.equal(cors.headers.get("access-control-allow-origin"), site);
  h.start();
  await h.ready();
  assert.equal((await h.send("not-a-ticket")).status, 401);
  const ticket = await h.session();
  assert.equal((await h.send(ticket, prompt, { origin: "https://other.example" })).status, 403);
  for (const invalid of [
    { baseUrl: "https://other.example" },
    { model: "hidden-account" },
    { task: "delete" },
    { messages: [] },
    { tools: [] },
    { prompt: "" },
    { previous: "X".repeat(limits.input) },
  ]) {
    const r = await h.send(ticket, { ...prompt, ...invalid });
    assert.ok([400, 413].includes(r.status));
  }
  assert.equal(h.calls.length, 0);
});
test("Railway sessions bind to the edge address and cannot be refreshed past a quota", async (t) => {
  const h = await harness(t, undefined, true);
  h.start();
  await h.ready();
  const a = { "x-real-ip": "2001:db8:1:2:3::4" },
    b = { "x-real-ip": "2001:db8:1:2::8" },
    c = { "x-real-ip": "203.0.113.5" };
  const ticket = await h.session(a);
  assert.equal((await h.send(ticket, prompt, c)).status, 401);
  assert.equal((await h.send(ticket)).status, 403);
  for (let i = 0; i < limits.perAddress; i++) {
    const r = await h.send(ticket, prompt, b);
    assert.equal(r.status, 200);
    await r.text();
  }
  const limited = await h.send(await h.session(b), prompt, b);
  assert.equal(limited.status, 429);
  assert.equal((await limited.json()).code, "limited");
  assert.equal((await h.send(await h.session(c), prompt, c)).status, 200);
  assert.equal(h.calls.length, limits.perAddress + 1);
});
test("A provider diagnostic cannot pass private details or leave a partial successful stream", async (t) => {
  const h = await harness(t, () => new Response(fakeToken, { status: 401 }));
  h.start();
  await h.ready();
  const r = await h.send(await h.session());
  assert.equal(r.status, 503);
  const s = await r.text();
  assert.ok(!s.includes(fakeToken));
  assert.match(s, /upstream/);
});
test("Duplicate jobs are refused, closing a visitor request cancels the provider", async (t) => {
  let wake!: () => void;
  const begin = new Promise<void>((resolve) => (wake = resolve));
  let stopped = false;
  const h = await harness(
    t,
    (init) =>
      new Promise((_resolve, reject) => {
        init.signal!.addEventListener(
          "abort",
          () => {
            stopped = true;
            reject(new Error("stop"));
          },
          { once: true },
        );
        wake();
      }),
  );
  h.start();
  await h.ready();
  const controller = new AbortController();
  const ticket = await h.session();
  const job = h.send(ticket, prompt, {}, controller.signal);
  await begin;
  assert.equal((await h.send(ticket)).status, 429);
  controller.abort();
  await assert.rejects(job);
  for (let i = 0; i < 60 && !stopped; i++) await pause(10);
  assert.equal(stopped, true);
  assert.equal(h.calls.length, 1);
});
test("Daily network, shared and lifetime grant caps survive connector restarts", () => {
  const dir = mkdtempSync(join(tmpdir(), "kite-grant-"));
  const file = join(dir, "quota.sqlite");
  try {
    let q = new Quota(file);
    const now = Date.now();
    for (let i = 0; i < limits.perAddress; i++) assert.equal(q.take("a", now), undefined);
    q.close();
    q = new Quota(file);
    assert.deepEqual(q.usage(now), { today: limits.perAddress, total: limits.perAddress });
    assert.equal(q.take("a", now), "limited");
    for (let i = limits.perAddress; i < limits.daily; i++) assert.equal(q.take("b" + i, now), undefined);
    assert.equal(q.take("other", now), "exhausted");
    for (let i = limits.daily; i < limits.total; i++)
      assert.equal(q.take("a", now + (i + 1) * limits.dayMs), undefined);
    assert.equal(q.take("c", now + 500 * limits.dayMs), "exhausted");
    assert.deepEqual(q.usage(now + 500 * limits.dayMs), { today: 0, total: limits.total });
    q.close();
  } finally {
    rmSync(dir, { force: true, recursive: true });
  }
  assert.deepEqual([...aliases([localName, model, "accounts/internal"])], [[model, localName]]);
});
