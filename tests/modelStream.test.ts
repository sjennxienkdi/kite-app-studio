import { test } from "node:test";
import assert from "node:assert/strict";
import { readModelStream } from "../app/modelStream";

const bytes = (s: string) => new TextEncoder().encode(s);
const delta = JSON.stringify({ type: "delta", text: "读完一章 📚" }) + "\n";
const end = '{"type":"done"}\n';
const idle = { first: 150, idle: 40 };
const ignore = () => {};

test("A complete UTF-8 record finishes even when the HTTP connection stays open", async () => {
  const whole = bytes(delta + end);
  let close!: () => void;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const b of whole) c.enqueue(Uint8Array.of(b));
      close = () => c.close();
    },
  });
  const snapshots: string[] = [];
  const answer = await readModelStream(
    body,
    new AbortController().signal,
    (t) => snapshots.push(t),
    undefined,
    idle,
  );
  assert.equal(answer, "读完一章 📚");
  assert.deepEqual(snapshots, [answer]);
  assert.equal(body.locked, false);
  close();
});

test("A stalled response without its final record stops without waiting for transport cancellation", async () => {
  let stopped = false;
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(bytes(delta));
    },
    cancel() {
      stopped = true;
      return new Promise<void>(() => {});
    },
  });
  await assert.rejects(
    readModelStream(body, new AbortController().signal, ignore, undefined, idle),
    /停止等待/,
  );
  assert.equal(stopped, true);
  assert.equal(body.locked, false);
});

test("Model stream requires explicit completion, rejects incomplete or trailing content", async () => {
  const signal = new AbortController().signal;
  const run = (s: string) => readModelStream(new Response(s).body!, signal, ignore);
  await assert.rejects(run(delta), /中断/);
  await assert.rejects(run(delta + end + delta), /结束标记/);
  await assert.rejects(run(delta + end + "{"), /结束标记/);
  await assert.rejects(run(end), /结束标记/);
  await assert.rejects(run(delta + '{"type":"error","message":"模型忙"}\n'), /模型忙/);
  assert.equal(await run(delta + end.trim()), "读完一章 📚");
});

test("Stop releases a pending browser stream and preserves the caller's abort reason", async () => {
  const c = new AbortController();
  const body = new ReadableStream<Uint8Array>();
  const job = readModelStream(body, c.signal, ignore);
  c.abort(new Error("用户停止"));
  await assert.rejects(job, /用户停止/);
  assert.equal(body.locked, false);
});

test("Only a hosted stream can switch responses and malformed or endless cursors fail closed", async () => {
  const marker = JSON.stringify({ type: "next", cursor: "c".repeat(32) }) + "\n";
  const signal = new AbortController().signal;
  const body = (s: string) => new Response(s).body!;
  let calls = 0;
  const client = {
    fail: (code: string) => Error(code),
    next: async () => {
      calls++;
      return body(marker);
    },
  };
  await assert.rejects(readModelStream(body(marker), signal, ignore), /后续输出/);
  for (const invalid of [marker + end, marker + delta, marker.replace("ccc", "/")])
    await assert.rejects(readModelStream(body(invalid), signal, ignore, client), /结束标记|后续输出/);
  assert.equal(calls, 0);
  await assert.rejects(readModelStream(body(marker), signal, ignore, client), /后续输出/);
  assert.equal(calls, 15);
});

test("Transport-only markers cannot keep a stalled model alive during handoff", async () => {
  const marker = JSON.stringify({ type: "next", cursor: "d".repeat(32) }) + "\n";
  const body = new Response(delta + marker).body!;
  let aborted = false;
  const client = {
    fail: (code: string) => Error(code),
    next: (_cursor: string, signal: AbortSignal) =>
      new Promise<never>((_ok, bad) => {
        signal.addEventListener(
          "abort",
          () => {
            aborted = true;
            bad(signal.reason);
          },
          { once: true },
        );
      }),
  };
  await assert.rejects(
    readModelStream(body, new AbortController().signal, ignore, client, idle),
    /停止等待/,
  );
  assert.equal(aborted, true);
  assert.equal(body.locked, false);
});
