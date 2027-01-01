import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { createBrowserStore } from "../app/browserStore";
import { StudioStore } from "../server/store";
import { HttpError, type Commit } from "../lib/domain/protocol";
import { samples, samplePlan } from "../app/home/samples";

function sample(): Commit {
  return {
    id: crypto.randomUUID(),
    name: "端侧试用",
    base: null,
    revision: {
      id: crypto.randomUUID(),
      created: Date.now(),
      request: "做一个应用",
      summary: "完成",
      engine: "manual",
      output: { type: "code", html: "<!doctype html><html><body>试用</body></html>" },
    },
  };
}
const status = (code: number) => (e: unknown) => e instanceof HttpError && e.status === code;

test("browser demo persists versions, review, archive and state, scoped to the browser database", async () => {
  const name = crypto.randomUUID();
  const one = createBrowserStore(name);
  const two = createBrowserStore(name);
  const isolated = createBrowserStore(crypto.randomUUID());
  const c = sample();
  const key = c.id;
  assert.deepEqual((await one.settings()).models, []);
  const created = await one.commit(c);
  assert.deepEqual(await two.commit(c), created);
  assert.equal((await two.list()).length, 1);
  await one.review(key, { revisionId: c.revision.id, key: "save", checked: true });
  await one.update(key, { base: 0, clear: false, changes: { record: "借用" } });
  await one.rename(key, "器材借还");
  assert.deepEqual((await two.project(key)).checked, ["save"]);
  assert.equal((await two.project(key)).name, "器材借还");
  await two.archive(key, true);
  await assert.rejects(one.project(key), status(404));
  await assert.rejects(one.state(key), status(404));
  assert.ok((await one.list())[0].archived);
  await one.archive(key, false);
  assert.deepEqual(await two.state(key), { version: 1, state: { record: "借用" } });
  assert.deepEqual(await isolated.list(), []);
  await assert.rejects(isolated.backup(key), status(404));
  await assert.rejects(
    isolated.update(key, { base: 0, changes: { record: "改写" }, clear: true }),
    status(404),
  );
});

test("competing browser tabs cannot overwrite a newer revision or stale data", async () => {
  const name = crypto.randomUUID();
  const a = createBrowserStore(name),
    b = createBrowserStore(name);
  const c = sample();
  await a.commit(c);
  await a.review(c.id, { revisionId: c.revision.id, key: "mobile", checked: true });
  const edit = { ...sample(), id: c.id, base: c.revision.id };
  const competing = { ...sample(), id: c.id, base: c.revision.id };
  const writes = await Promise.allSettled([a.commit(edit), b.commit(competing)]);
  assert.equal(writes.filter((w) => w.status === "fulfilled").length, 1);
  assert.ok(writes.some((w) => w.status === "rejected" && status(409)(w.reason)));
  const p = await b.project(c.id);
  assert.equal(p.versions.length, 2);
  assert.equal(p.checked, undefined);
  await assert.rejects(
    a.review(c.id, { revisionId: c.revision.id, key: "save", checked: true }),
    status(409),
  );
  const patch = { base: 0, operationId: crypto.randomUUID(), changes: { a: "进入" }, clear: false };
  assert.deepEqual(await a.update(c.id, patch), { version: 1 });
  assert.deepEqual(await b.update(c.id, patch), { version: 1 });
  await assert.rejects(b.update(c.id, { ...patch, operationId: crypto.randomUUID() }), status(409));
  assert.deepEqual(await b.update(c.id, { ...patch, base: 1, changes: { a: null, b: "保留" } }), {
    version: 2,
  });
  assert.deepEqual(await a.state(c.id), { version: 2, state: { b: "保留" } });
});

test("duplicate revision IDs and broken backup imports leave the browser database untouched", async () => {
  const db = createBrowserStore(crypto.randomUUID());
  const c = sample();
  await db.commit(c);
  await assert.rejects(db.commit({ ...c, id: crypto.randomUUID() }), status(409));
  const backup = await db.backup(c.id);
  backup.versions[0].output = {
    type: "code",
    html: "<html><body><script src='https://example.org/x'></script></body></html>",
  };
  await assert.rejects(db.importCopy(backup), /外部/);
  assert.equal((await db.list()).length, 1);
  assert.deepEqual((await db.project(c.id)).versions, [c.revision]);
});

test("SQLite and browser-only demo can exchange complete backups without sharing project identity", async (t) => {
  const db = new StudioStore(":memory:");
  t.after(() => db.close());
  const browser = createBrowserStore(crypto.randomUUID());
  const c = sample();
  db.commit(c);
  db.updateState(c.id, { base: 0, clear: false, changes: { cost: "500" } });
  const copy = await browser.importCopy(db.backup(c.id));
  const first = await browser.project(copy.id);
  assert.notEqual(first.id, c.id);
  assert.notEqual(first.versions[0].id, c.revision.id);
  const edit = sample().revision;
  edit.output = { type: "app", plan: samplePlan(samples.find((i) => i.kind === "scene3d")!) };
  await browser.commit({ id: copy.id, name: copy.name, base: first.versions[0].id, revision: edit });
  await browser.update(copy.id, { base: 0, clear: false, changes: { theme: "夜航" } });
  const back = db.importCopy(await browser.backup(copy.id));
  assert.equal(db.project(back.id).versions.length, 2);
  assert.deepEqual(db.project(back.id).versions[1].output, edit.output);
  assert.deepEqual(db.snapshot(back.id).state, { cost: "500", theme: "夜航" });
  assert.deepEqual(db.snapshot(c.id).state, { cost: "500" });
});
