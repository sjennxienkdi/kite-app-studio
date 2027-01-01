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
