import { test } from "node:test";
import assert from "node:assert/strict";
import { createWriter } from "../app/state";
import { APIError } from "../app/api";
import type { Patch, StateUpdate } from "../lib/domain/protocol";

test("writes serialize and advance a frame's base version in order", async () => {
  const calls: number[] = [];
  const writer = createWriter("a", 0, async (_id, input) => {
    calls.push(input.base);
    return { version: input.base + 1 };
  });
  await Promise.all([1, 2, 3].map((n) => writer.write({ clear: false, changes: { a: String(n) } })));
  assert.deepEqual(calls, [0, 1, 2]);
  assert.equal(writer.busy, false);
  assert.equal(writer.version, 3);
  assert.equal(writer.failed, false);
});
test("a failed batch merges into later edits, while clear() discards all older values", async () => {
  const requests: StateUpdate[] = [];
  const writer = createWriter("b", 3, async (_id, input) => {
    requests.push(input);
    if (requests.length % 2 !== 0) throw new APIError(400, "invalid");
    return { version: input.base + 1 };
  });
  await assert.rejects(writer.write({ clear: false, changes: { a: "first", b: "keep" } }));
  assert.equal(writer.failed, true);
  await writer.write({ clear: false, changes: { a: "second", c: null } });
  assert.deepEqual({ ...requests[1].changes }, { a: "second", b: "keep", c: null });
  assert.equal(requests[1].base, 3);
  await assert.rejects(writer.write({ clear: false, changes: { a: "third" } }));
  await writer.write({ clear: true, changes: { newKey: "kept" } });
  const { operationId, ...request } = requests[3];
  assert.match(operationId ?? "", /^[0-9a-f-]{36}$/);
  assert.deepEqual(request, { base: 4, clear: true, changes: { newKey: "kept" } });
});
test("a lost response retries the same operation exactly once", async () => {
  const operations: StateUpdate[] = [];
  const writer = createWriter("retry", 0, async (_id, input) => {
    operations.push(input);
    if (operations.length === 1) throw new Error("lost");
    return { version: 1 };
  });
  await writer.write({ clear: false, changes: { k: "one" } });
  assert.equal(operations.length, 2);
  assert.ok(operations[0].operationId);
  assert.deepEqual(operations[1], operations[0]);
  assert.equal(writer.version, 1);
});
test("stale windows cannot silently adopt a different window's base version", async () => {
  let version = 0;
  const send = async (_id: string, input: Patch & { base: number }) => {
    if (input.base !== version) throw new APIError(409, "conflict");
    return { version: ++version };
  };
  const a = createWriter("same", 0, send),
    b = createWriter("same", 0, send);
  const patch = { clear: false, changes: { k: "current" } };
  const first = a.write(patch);
  const other = b.write({ clear: false, changes: { k: "stale" } });
  await first;
  await assert.rejects(other, /conflict/);
  assert.equal(b.version, 0);
  assert.equal(a.version, 1);
  assert.equal(version, 1);
});
