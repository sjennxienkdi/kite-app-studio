import { test } from "node:test";
import assert from "node:assert/strict";
import { activityRecorder, describeStep, durationLabel } from "../app/studio/activity";
import {
  maxPending,
  queueReducer,
  recoverSession,
  runnable,
  type Job,
  type Queue,
} from "../app/studio/queue";
import { contentReview, fileSize, layoutResult } from "../app/studio/release";
import { revisionSchema } from "../lib/domain/protocol";
import { LIMITS } from "../lib/domain/blueprint";

const job = (prompt: string): Job => ({
  id: crypto.randomUUID(),
  input: { prompt, style: "auto", model: "local" },
});
const one = job("改成绿色"),
  two = job("加标签"),
  three = job("加统计");
const original: Queue = { paused: false, items: [one, two, three] };
const available = {
  revision: "v3",
  ready: "v3",
  editing: false,
  busy: false,
  failed: false,
  blocked: false,
};

test("the queue tracks identities and position through edits, moves and deletion", () => {
  let q = queueReducer(original, { type: "move", id: three.id, direction: -1 });
  assert.deepEqual(q.items, [one, three, two]);
  q = queueReducer(q, { type: "edit", id: three.id });
  assert.equal(runnable(q, available), undefined);
  q = queueReducer(q, { type: "saveEdit", id: three.id, prompt: "   ", model: "local" });
  assert.equal(q.editing, three.id);
  q = queueReducer(q, { type: "saveEdit", id: three.id, prompt: "  加月报 ", model: "auto" });
  assert.equal(q.editing, undefined);
  assert.deepEqual(q.items[1], { ...three, input: { ...three.input, prompt: "加月报", model: "auto" } });
  q = queueReducer(q, { type: "remove", id: one.id });
  assert.equal(runnable(q, available)?.id, three.id);
  assert.deepEqual(original.items, [one, two, three]);
  assert.equal(three.input.prompt, "加统计");
});
test("successive jobs only start with the latest ready revision and an idle, unblocked studio", () => {
  for (const change of [
    { revision: undefined },
    { revision: "v4" },
    { ready: undefined },
    { failed: true },
    { busy: true },
    { blocked: true },
    { editing: true },
  ])
    assert.equal(runnable(original, { ...available, ...change }), undefined);
  assert.equal(runnable(original, available)?.id, one.id);
  const next = queueReducer(original, { type: "start", id: one.id });
  assert.deepEqual(next.items, [two, three]);
  assert.equal(queueReducer(next, { type: "start", id: one.id }), next);
  assert.equal(runnable(next, { ...available, revision: "v4" }), undefined);
  assert.equal(runnable(next, { ...available, revision: "v4", ready: "v4" }), two);
});
test("pausing never consumes an item; a full or duplicate queue remains unchanged", () => {
  const paused = queueReducer(original, { type: "pause" });
  assert.equal(queueReducer(paused, { type: "start", id: one.id }), paused);
  assert.equal(runnable(paused, available), undefined);
  assert.equal(runnable(queueReducer(paused, { type: "resume" }), available), one);
  assert.equal(queueReducer(original, { type: "append", job: two }), original);
  const full = { ...original, items: Array.from({ length: maxPending }, (_, i) => job(String(i))) };
  assert.equal(queueReducer(full, { type: "append", job: one }), full);
});
test("a tab can recover interrupted work, preserving a separate draft and its CSV without replaying a committed job", () => {
  const active = {
    ...one,
    input: { ...one.input, sheet: { filename: "测试.csv", columns: ["姓名"], rows: [["阿兰"]] } },
  };
  const data = JSON.stringify({ first: true, active, draft: "新想法", items: [two, two, three] });
  const restored = recoverSession(data);
  assert.deepEqual(restored.active, active);
  assert.deepEqual(restored.items, [two, three]);
  assert.equal(restored.draft, "新想法");
  assert.deepEqual(recoverSession(data, [one.id, two.id]), {
    first: true,
    draft: "新想法",
    items: [three],
    active: undefined,
  });
  for (const malformed of [
    "{",
    null,
    JSON.stringify({ ...restored, draft: "x".repeat(LIMITS.prompt + 1) }),
    JSON.stringify({ ...restored, active: { id: "?", input: 1 } }),
  ])
    assert.deepEqual(recoverSession(malformed), { draft: "", items: [], first: false });
});
test("stream deltas become a bounded history of phases and repair remains visible", () => {
  let now = 30;
  const log = activityRecorder(() => now);
  log.update({ step: "understand", detail: "temporary" });
  now += 150;
  const first = log.update({ step: "code", source: "temporary" });
  for (let i = 0; i < 1000; i++) log.update({ step: "code", source: "x".repeat(i) });
  now += 900;
  log.update({ step: "check", source: "private source" });
  log.update({ step: "repair" });
  log.update({ step: "check" });
  const steps = log.update({ step: "save" });
  assert.deepEqual(
    steps.map((s) => s.step),
    ["understand", "code", "check", "repair", "check", "save"],
  );
  assert.equal(steps[0].elapsed, 150);
  assert.equal(steps[1].elapsed, 900);
  assert.equal(first[1].chars, 9);
  assert.equal(steps[1].chars, 999);
  assert.equal(steps.at(-1)?.elapsed, undefined);
  assert.equal(JSON.stringify(steps).includes("temporary"), false);
  assert.equal(JSON.stringify(steps).includes("private source"), false);
  assert.match(describeStep(steps[2], steps[3]), /检查未通过/);
  assert.match(describeStep({ step: "plan", route: "fallback" }), /端侧/);
  assert.match(durationLabel(61300), /1 分 1 秒/);
  now += 50;
  assert.equal(log.finish().at(-1)?.elapsed, 50);
});
test("legacy projects stay valid, and additional history allows no raw model output", () => {
  const legacy = {
    request: "清单",
    id: crypto.randomUUID(),
    created: 1,
    engine: "model",
    summary: "ok",
    output: { type: "code", html: "<html></html>" },
  };
  assert.ok(revisionSchema.safeParse(legacy).success);
  assert.ok(
    revisionSchema.safeParse({ ...legacy, activity: [{ step: "code", chars: 30 }, { step: "save" }] })
      .success,
  );
  for (const activity of [
    [{ step: "code", source: "..." }],
    [{ step: "none" }],
    [{ step: "check", elapsed: -1 }],
    Array(17).fill({ step: "plan" }),
  ])
    assert.equal(revisionSchema.safeParse({ ...legacy, activity }).success, false);
});
test("screen checks distinguish harmless rounding, horizontal overflow and broken artwork", () => {
  const metric = { viewport: 375, contentWidth: 376, brokenImages: 0 };
  assert.equal(layoutResult(metric).level, "pass");
  const report = layoutResult({ ...metric, contentWidth: 808, brokenImages: 2 });
  assert.equal(report.level, "warning");
  assert.match(report.detail, /433 px/);
  assert.match(report.detail, /2 张/);
});
test("a release review never prints potential secret values and estimates UTF-8 file size", () => {
  const header = '<meta name="viewport" content="width=device-width">';
  assert.deepEqual(contentReview(header + '<img src="data:image/png;base64,abcd">'), []);
  const literal = "example-value-to-omit";
  const warnings = contentReview(
    '<img src="https://example.invalid/x.png"><script>const apiKey="' +
      literal +
      '"; fetch("/api")</script>',
  );
  assert.equal(warnings.length, 4);
  assert.equal(warnings.join("").includes(literal), false);
  assert.equal(fileSize("计".repeat(512)), "2 KB");
});

import { compareVersions, versionMatches } from "../app/studio/history";
import type { Revision } from "../lib/domain/blueprint";

test("the diff folds unchanged lines and compares exact versions in either order", () => {
  const older = "A\nB\nC\nD\nE\nF\nG\nH\n";
  const newer = "A\nB\nC\nD\nE\nF\nG\nHello\nWorld\n";
  const view = compareVersions(older, newer);
  assert.equal(view?.added, 2);
  assert.equal(view?.removed, 1);
  assert.equal(view?.blocks[0].count, 7);
  assert.equal(view?.blocks.find((b) => b.kind === "remove")?.start, 8);
  assert.equal(compareVersions(newer, older)?.removed, 2);
  assert.equal(compareVersions(older, older.replaceAll("\n", "\r\n"))?.blocks.length, 0);
});
test("searching messages preserves actual version numbers across filtered results", () => {
  const revisions: Revision[] = ["待办", "改个标题", "添加日期"].map((request, i) => ({
    request,
    engine: "manual",
    summary: "summary " + (i + 1),
    created: i,
    id: crypto.randomUUID(),
    output: { type: "code", html: "<body>demo</body>" },
  }));
  const pos = (q: string) => versionMatches(revisions, q).map(({ index }) => index);
  assert.deepEqual(pos(""), [2, 1, 0]);
  assert.deepEqual(pos("  v2 "), [1]);
  assert.deepEqual(pos("日期"), [2]);
  assert.deepEqual(pos("summary 1"), [0]);
  assert.deepEqual(pos("无匹配"), []);
});
