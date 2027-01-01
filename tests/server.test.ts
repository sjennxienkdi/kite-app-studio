import assert from "node:assert/strict";
import { test } from "node:test";
import { once } from "node:events";
import { createServer, type RequestListener } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StudioStore } from "../server/store";
import { createApi } from "../server/api";
import { containerProvider, providerFromEnv } from "../server/config";
import { askProvider, parseStream } from "../server/agent/provider";
import { HttpError, type Commit, type ModelRequest } from "../lib/domain/protocol";
import { messages } from "../server/agent/instructions";

const token = "unit-test-only";
test("container reads the runtime mount without changing host settings or leaking into process.env", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "kite-config-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "model");
  assert.equal(containerProvider(file), null);
  const initialPort = process.env.PORT;
  const initialKey = process.env.OPENAI_API_KEY;
  writeFileSync(file, "OPENAI_BASE_URL=\nOPENAI_MODEL=\n");
  assert.equal(containerProvider(file), null);
  for (const host of ["localhost", "127.0.0.1", "[::1]"]) {
    writeFileSync(
      file,
      [
        "PORT=9999",
        "KITE_DATA_DIR=/not-used",
        "OPENAI_BASE_URL=http://" + host + ":8080/v1/",
        'OPENAI_API_KEY="test # key"',
        "OPENAI_MODEL=one",
        "KITE_MODELS=two,one",
      ].join("\n"),
    );
    assert.deepEqual(containerProvider(file), {
      ...provider,
      baseUrl: "http://host.docker.internal:8080/v1",
      apiKey: "test # key",
    });
  }
  writeFileSync(file, "OPENAI_BASE_URL=https://localhost.example.net/v1\nOPENAI_MODEL=one\n");
  assert.equal(containerProvider(file)?.baseUrl, "https://localhost.example.net/v1");
  assert.equal(process.env.PORT, initialPort);
  assert.equal(process.env.OPENAI_API_KEY, initialKey);
});
test("unreadable or invalid container model configuration falls back without disclosing its contents", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "kite-bad-config-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, "model");
  const warnings: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => warnings.push(args.join(" ")));
  assert.equal(containerProvider(folder), null);
  const invalid = "not a url with private-content";
  writeFileSync(file, "OPENAI_BASE_URL=" + invalid + "\nOPENAI_MODEL=one\nOPENAI_API_KEY=private-key\n");
  assert.equal(containerProvider(file), null);
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every((line) => line.includes("端侧模式") && !line.includes("private")));
  assert.throws(
    () => providerFromEnv({ OPENAI_BASE_URL: invalid, OPENAI_MODEL: "one" }),
    (error) => error instanceof Error && error.message === "Invalid model URL" && !("input" in error),
  );
});
const provider = {
  baseUrl: "http://localhost:8088/v1",
  model: "one",
  models: ["one", "two"],
  apiKey: token,
};
const req: ModelRequest = { prompt: "做一个计算器", style: "auto", task: "code", model: "one" };
const sample = (id: string = crypto.randomUUID(), base: string | null = null): Commit => ({
  id,
  name: "本地测试",
  base,
  revision: {
    id: crypto.randomUUID(),
    created: Date.now(),
    request: "测试",
    summary: "新建",
    engine: "manual",
    output: { type: "code", html: "<html><body>测试</body></html>" },
  },
});
async function collect(stream: AsyncIterable<string>) {
  let result = "";
  for await (const s of stream) result += s;
  return result;
}
const delta = (value: string) =>
  "data: " + JSON.stringify({ choices: [{ delta: { content: value } }] }) + "\r\n\r\n";
function bytes(source: string) {
  const raw = new TextEncoder().encode(source);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (let i = 0; i < raw.length; i += 2) controller.enqueue(raw.slice(i, i + 2));
      controller.close();
    },
  });
}
test("SQLite reopens with committed revisions, per-project state and reversible archives", () => {
  const folder = mkdtempSync(join(tmpdir(), "kite-test-"));
  const file = join(folder, "studio.sqlite");
  let db = new StudioStore(file);
  try {
    const a = sample(),
      b = sample(),
      next = sample(a.id, a.revision.id);
    const updated = db.commit(a);
    assert.equal(db.commit(a), updated);
    db.commit(b);
    db.rename(a.id, "改名");
    db.updateState(a.id, { base: 0, clear: false, changes: { score: "123", view: "night" } });
    db.commit(next);
    assert.throws(
      () => db.commit(sample(a.id, a.revision.id)),
      (e) => e instanceof HttpError && e.status === 409,
    );
    assert.deepEqual(db.project(a.id).versions, [a.revision, next.revision]);
    assert.deepEqual(db.snapshot(b.id), { state: {}, version: 0 });
    db.close();
    db = new StudioStore(file);
    assert.equal(db.project(a.id).name, "改名");
    assert.equal(db.list().find((p) => p.id === a.id)?.count, 2);
    assert.deepEqual(db.snapshot(a.id), { state: { score: "123", view: "night" }, version: 1 });
    db.archive(a.id, true);
    assert.throws(() => db.project(a.id), /回收站/);
    assert.throws(() => db.updateState(a.id, { base: 1, clear: true, changes: {} }), /不可用/);
    assert.throws(() => db.commit(sample(a.id, next.revision.id)), /刷新/);
    db.archive(a.id, false);
    db.updateState(a.id, { base: 1, clear: false, changes: { view: null } });
    assert.deepEqual(db.snapshot(a.id).state, { score: "123" });
    assert.throws(
      () => db.updateState(a.id, { base: 2, clear: true, changes: { data: "大".repeat(2000001) } }),
      /超过/,
    );
    assert.deepEqual(db.snapshot(a.id), { state: { score: "123" }, version: 2 });
    db.updateState(a.id, { base: 2, clear: true, changes: { seed: "1" } });
    assert.deepEqual(db.snapshot(a.id), { state: { seed: "1" }, version: 3 });
  } finally {
    db.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
test("concurrent stale edits cannot overwrite an existing commit", () => {
  const db = new StudioStore(":memory:");
  try {
    const a = sample(),
      b = sample(a.id);
    db.commit(a);
    assert.throws(
      () => db.commit(b),
      (e) => e instanceof HttpError && e.status === 409,
    );
    const other = sample();
    other.revision.id = a.revision.id;
    assert.throws(
      () => db.commit(other),
      (e) => e instanceof HttpError && e.status === 409,
    );
    assert.equal(db.list().length, 1);
    assert.equal(db.project(a.id).versions.length, 1);
  } finally {
    db.close();
  }
});
test("SSE decoder handles split UTF-8, metadata, keepalive comments and termination", async () => {
  const s =
    ": ping\r\ndata: " +
    JSON.stringify({ choices: [{ delta: { reasoning_content: "private", role: "assistant" } }] }) +
    "\n\n" +
    delta("多字节 🌱") +
    delta("完成") +
    'data: {"usage":{}}\ndata: [DONE]\n' +
    delta("extra");
  assert.equal(await collect(parseStream(bytes(s))), "多字节 🌱完成");
  await assert.rejects(collect(parseStream(bytes("data: malformed"))), /中断/);
  await assert.rejects(collect(parseStream(bytes(delta("incomplete")))), /中断/);
  assert.equal(
    await collect(parseStream(bytes(delta("complete") + 'data: {"choices":[{"finish_reason":"stop"}]}'))),
    "complete",
  );
  await assert.rejects(
    collect(parseStream(bytes('data: {"choices":[{"finish_reason":"length"}]}'))),
    /长度/,
  );
  await assert.rejects(collect(parseStream(bytes('data: {"error":{"message":"private"}}'))), /服务商/);
});
test("model client allows named models only and never echoes provider failures", async () => {
  assert.equal(providerFromEnv({}), null);
  assert.equal(
    providerFromEnv({
      OPENAI_BASE_URL: "http://localhost:8088/v1/",
      OPENAI_MODEL: "one",
      KITE_MODELS: "one,two, two",
    })?.models.length,
    2,
  );
  assert.throws(() => providerFromEnv({ OPENAI_BASE_URL: "file:///a", OPENAI_MODEL: "one" }));
  let called = 0;
  const mock: typeof fetch = async (url, init) => {
    called++;
    assert.equal(String(url), provider.baseUrl + "/chat/completions");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer " + token);
    assert.equal(init?.redirect, "error");
    assert.equal(JSON.parse(String(init?.body)).stream, true);
    return Response.json({ choices: [{ message: { content: "done", reasoning: "private" } }] });
  };
  const signal = new AbortController().signal;
  await assert.rejects(
    collect(askProvider(provider, { ...req, model: "unknown" }, signal, mock)),
    /不可用/,
  );
  assert.equal(called, 0);
  assert.equal(await collect(askProvider(provider, req, signal, mock)), "done");
  for (const status of [400, 401, 403, 404, 413, 429, 502]) {
    const error: typeof fetch = async () => new Response("exception: " + token, { status });
    await assert.rejects(
      collect(askProvider(provider, req, signal, error)),
      (e) => e instanceof HttpError && !e.message.includes(token),
    );
  }
  const interrupted: typeof fetch = async () => new Response(bytes("data: [DONE]\n"));
  await assert.rejects(collect(askProvider(provider, req, signal, interrupted)), /未收到/);
  const noSheet = messages({
    ...req,
    task: "compose",
    sheet: { filename: "f.csv", columns: ["名字"], rows: [["隐私内容"]] },
  });
  assert.ok(!JSON.stringify(noSheet).includes("隐私内容"));
});
async function listen(handler: RequestListener) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  return {
    base,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
test("HTTP validates origins, input shape, headers and revision conflicts", async () => {
  const db = new StudioStore(":memory:");
  const server = await listen(createApi(db, provider));
  const url = server.base + "/api/";
  const headers = { "content-type": "application/json", "x-kite-client": "studio" };
  const call = (path: string, method = "GET", value?: unknown) =>
    fetch(url + path, { headers, method, body: JSON.stringify(value) });
  try {
    assert.equal((await fetch(url + "projects")).status, 403);
    assert.equal(
      (await fetch(url + "projects", { headers: { ...headers, origin: "https://other.invalid" } }))
        .status,
      403,
    );
    const settings = await (await call("settings")).text();
    assert.deepEqual(JSON.parse(settings).models, ["one", "two"]);
    assert.ok(!settings.includes(token) && !settings.includes(provider.baseUrl));
    assert.equal((await call("commits", "POST", {})).status, 400);
    assert.equal(
      (
        await fetch(url + "commits", {
          method: "POST",
          headers: { "x-kite-client": "studio" },
          body: "{}",
        })
      ).status,
      415,
    );
    const a = sample();
    assert.equal((await call("commits", "POST", a)).status, 200);
    assert.equal((await call("commits", "POST", sample(a.id))).status, 409);
    const path = "projects/" + a.id;
    assert.equal((await call(path, "PATCH", { name: "更新" })).status, 200);
    assert.equal((await (await call(path)).json()).name, "更新");
    const change = { base: 0, operationId: crypto.randomUUID(), clear: false, changes: { k: "v" } };
    assert.equal((await call(path + "/state", "PATCH", change)).status, 200);
    assert.deepEqual(await (await call(path + "/state", "PATCH", change)).json(), { version: 1 });
    assert.equal(
      (await call(path + "/state", "PATCH", { ...change, operationId: crypto.randomUUID() })).status,
      409,
    );
    assert.equal(
      (await call(path + "/state", "PATCH", { base: 1, clear: false, changes: { constructor: "x" } }))
        .status,
      400,
    );
    assert.equal(
      (await call(path + "/state", "PATCH", { base: 0, clear: false, changes: { k: "old" } })).status,
      409,
    );
    assert.deepEqual(await (await call(path + "/state")).json(), { state: { k: "v" }, version: 1 });
    assert.equal((await call(path + "/archive", "PUT", { archived: true })).status, 200);
    assert.equal((await call(path)).status, 404);
    assert.equal((await call("unknown")).status, 404);
    assert.equal(
      (await call("generate", "POST", { ...req, model: "x", baseUrl: "http://invalid" })).status,
      400,
    );
  } finally {
    server.close();
    db.close();
  }
});
test("model → HTTP → NDJSON keeps event order and omits unrelated provider data", async () => {
  const upstream = await listen((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(delta("运行"));
    res.end(delta("成功") + "data: [DONE]\n\n");
  });
  const db = new StudioStore(":memory:");
  const server = await listen(createApi(db, { ...provider, baseUrl: upstream.base }));
  try {
    const response = await fetch(server.base + "/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json", "x-kite-client": "studio" },
      body: JSON.stringify(req),
    });
    assert.match(response.headers.get("content-type") || "", /ndjson/);
    assert.deepEqual(
      (await response.text())
        .trim()
        .split("\n")
        .map((s) => JSON.parse(s)),
      [{ type: "delta", text: "运行" }, { type: "delta", text: "成功" }, { type: "done" }],
    );
  } finally {
    server.close();
    upstream.close();
    db.close();
  }
});

test("a backup imports full history under fresh IDs and isolates subsequent edits", async () => {
  const db = new StudioStore(":memory:");
  const server = await listen(createApi(db, null));
  const headers = { "content-type": "application/json", "x-kite-client": "studio" };
  const call = (path: string, data?: unknown) =>
    fetch(server.base + "/api/" + path, {
      headers,
      method: data ? "POST" : "GET",
      body: JSON.stringify(data),
    });
  try {
    const first = sample();
    const second = sample(first.id, first.revision.id);
    db.commit(first);
    db.commit(second);
    db.updateState(first.id, { base: 0, clear: false, changes: { rows: "第一条", answer: "42" } });
    const download = await call("projects/" + first.id + "/backup");
    assert.equal(download.status, 200);
    const doc = await download.json();
    assert.equal(doc.format, "kite.project");
    assert.equal(doc.versions.length, 2);
    assert.ok(!("id" in doc), "the destination ID is not transferable");
    const imported = await call("backups", doc);
    assert.equal(imported.status, 201);
    const { id } = await imported.json();
    assert.notEqual(id, first.id);
    assert.deepEqual(db.snapshot(id), { state: doc.state, version: 0 });
    const copy = db.project(id);
    assert.notEqual(copy.versions[1].id, second.revision.id);
    assert.notEqual(copy.versions[0].id, first.revision.id);
    assert.deepEqual(
      copy.versions.map((r) => r.output),
      [first.revision.output, second.revision.output],
    );
    db.commit(sample(id, copy.versions[1].id));
    db.updateState(id, { base: 0, clear: true, changes: { answer: "33" } });
    assert.equal(db.snapshot(first.id).state.answer, "42");
    assert.equal(db.project(first.id).versions.length, 2);
    assert.equal(db.list().length, 2);
    db.archive(first.id, true);
    assert.equal((await call("projects/" + first.id + "/backup")).status, 404);
  } finally {
    server.close();
    db.close();
  }
});

test("state updates reject reserved and excessive keys before applying valid sibling changes", async (t) => {
  const db = new StudioStore(":memory:");
  const server = await listen(createApi(db, null));
  t.after(() => {
    server.close();
    db.close();
  });
  const first = sample();
  db.commit(first);
  const url = server.base + "/api/projects/" + first.id + "/state";
  for (const changes of [
    ...["__proto__", "prototype", "constructor"].map((key) => ({ title: "partial", [key]: "invalid" })),
    Object.fromEntries(Array.from({ length: 601 }, (_, i) => ["k" + i, null])),
  ]) {
    const response = await fetch(url, {
      method: "PATCH",
      headers: { "content-type": "application/json", "x-kite-client": "studio" },
      body: JSON.stringify({ base: 0, clear: false, changes }),
    });
    assert.equal(response.status, 400);
    assert.deepEqual(db.snapshot(first.id), { state: {}, version: 0 });
  }
});

test("invalid backups and invalid source in a later version leave no partial project", async () => {
  const db = new StudioStore(":memory:");
  const server = await listen(createApi(db, null));
  const headers = { "content-type": "application/json", "x-kite-client": "studio" };
  try {
    const first = sample();
    db.commit(first);
    const doc = db.backup(first.id);
    const invalid = {
      ...sample().revision,
      output: { type: "code", html: "<html><body><script>const x = ;</script></body></html>" },
    };
    for (const body of [
      { ...doc, id: first.id },
      { ...doc, version: 9 },
      { ...doc, versions: [] },
      { ...doc, versions: Array(501).fill(first.revision) },
      { ...doc, state: { ["__proto__"]: "invalid", title: "partial" } },
      { ...doc, state: Object.fromEntries(Array.from({ length: 301 }, (_, i) => ["k" + i, "v"])) },
      { ...doc, state: { constructor: "invalid" } },
      { ...doc, versions: [...doc.versions, invalid] },
    ]) {
      const response = await fetch(server.base + "/api/backups", {
        headers,
        method: "POST",
        body: JSON.stringify(body),
      });
      assert.equal(response.status, 400);
      assert.deepEqual(db.backup(first.id), doc);
      assert.equal(db.list().length, 1);
    }
  } finally {
    server.close();
    db.close();
  }
});

test("a no-op on one key cannot grant stale writers a newer version for other keys", () => {
  const db = new StudioStore(":memory:");
  try {
    const project = sample();
    db.commit(project);
    const operationId = crypto.randomUUID();
    const patch = { base: 0, operationId, clear: false, changes: { a: "same", b: "different" } };
    db.updateState(project.id, patch);
    assert.deepEqual(db.updateState(project.id, patch), { version: 1 });
    assert.throws(
      () =>
        db.updateState(project.id, {
          ...patch,
          operationId: crypto.randomUUID(),
          changes: { a: "same" },
        }),
      (e) => e instanceof HttpError && e.status === 409,
    );
    db.updateState(project.id, { base: 1, clear: false, changes: { c: "new" } });
    assert.throws(
      () => db.updateState(project.id, patch),
      (e) => e instanceof HttpError && e.status === 409,
    );
  } finally {
    db.close();
  }
});
