import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { addFault, readFault, repairPrompt, type ConsoleEntry } from "../lib/renderer/diagnostics";
import { previewFile } from "../lib/renderer/file";
import { readMeasurement } from "../lib/renderer/measure";
import { layoutResult } from "../app/studio/release";
import { readGroups, matchingIndexes, editGroup } from "../app/studio/data";

async function frame(check = false, body = "<button>操作</button>") {
  const code = readFileSync(new URL("../lib/renderer/bridge.js", import.meta.url), "utf8")
    .replace("__TOKEN__", '"unit"')
    .replace("__CHECK__", String(check))
    .replace("__SEED__", JSON.stringify({ a: "storage-only-value" }));
  const sent: Record<string, unknown>[] = [];
  let ready!: () => void;
  const loaded = new Promise<void>((r) => {
    ready = r;
  });
  const vc = new VirtualConsole();
  const dom = new JSDOM("<script>" + code + "</script><body>" + body + "</body>", {
    runScripts: "dangerously",
    url: "https://kite.test/",
    virtualConsole: vc,
    beforeParse(w) {
      Object.defineProperty(w.HTMLElement.prototype, "innerText", {
        get() {
          return this.textContent;
        },
      });
      Object.defineProperty(w.HTMLElement.prototype, "getClientRects", { value: () => [1] });
      w.URL.createObjectURL = () => "blob:null/fixture";
      w.URL.revokeObjectURL = () => {};
      w.postMessage = (data: Record<string, unknown>) => {
        sent.push(data);
        if (data.type === "ready") ready();
      };
    },
  });
  await loaded;
  return { w: dom.window, sent, close: () => dom.window.close() };
}

test("scaled or unmeasured previews request a manual check instead of failing a valid application", () => {
  for (const width of [0, 1024, NaN, "900", -2]) {
    const metric = readMeasurement({ viewport: width, contentWidth: 1024, brokenImages: 0 }, 900);
    assert.equal(layoutResult(metric).level, "warning");
    assert.match(metric.layoutNotice!, /核对/);
  }
  const normal = readMeasurement({ viewport: 883, contentWidth: 883, brokenImages: 0 }, 900);
  assert.equal(layoutResult(normal).level, "pass");
  const overflow = readMeasurement({ viewport: 375, contentWidth: 400, brokenImages: 0 }, 375);
  assert.match(layoutResult(overflow).detail, /25 px/);
});

test("CSV clicks on appended and detached blob anchors request confirmation without trusted activation", async () => {
  const { w, sent, close } = await frame();
  try {
    const blob = new w.Blob(["标题,借出\n示波器,1"], { type: "text/csv;charset=utf-8" });
    const link = w.document.createElement("a");
    link.download = "器材借还记录.csv";
    link.href = w.URL.createObjectURL(blob);
    w.document.body.append(link);
    link.click();
    link.remove();
    link.click();
    w.URL.revokeObjectURL(link.href);
    link.click();
    link.href = "https://example.invalid/records.csv";
    link.click();
    const requests = sent.filter((e) => e.type !== "ready");
    assert.deepEqual(
      requests.map((e) => e.type),
      ["file", "file", "file-error", "link"],
    );
    for (const e of requests.slice(0, 2)) {
      assert.equal(e.file, blob);
      assert.equal(e.activated, false);
      assert.equal(e.filename, "器材借还记录.csv");
    }
  } finally {
    close();
  }
});

test("sandbox startup cannot download, and the parent validates extension, MIME and size", async () => {
  const { w, sent, close } = await frame(true);
  try {
    const link = w.document.createElement("a");
    link.download = "test.csv";
    link.href = "data:text/csv,a%2Cb";
    w.document.body.append(link);
    link.click();
    assert.equal(sent.filter((e) => e.type === "file").length, 0);
    const data = new Blob(["a,b"], { type: "text/html" });
    const csv = previewFile(data, "../清单.CSV")!;
    assert.equal(csv.type, "text/csv");
    assert.equal(csv.name, "___清单.csv");
    assert.equal(previewFile(data, "bad.csv.html"), undefined);
    assert.equal(previewFile(data, "app.exe"), undefined);
    assert.equal(previewFile(new Blob([new Uint8Array(8388609)]), "large.csv"), undefined);
  } finally {
    close();
  }
});
test(
  "real bridge catches errors, rejections and console.error without walking logged objects",
  { timeout: 3000 },
  async () => {
    const { w, sent, close } = await frame();
    try {
      const sensitive = {
        get unsafe() {
          throw Error("must not read");
        },
        value: "form input",
      };
      w.console.log("irrelevant");
      w.console.warn("attention");
      w.console.error("broken", sensitive);
      w.console.error("broken", sensitive);
      const err = new w.Error("value missing");
      err.stack =
        "value missing\n    at save (about:srcdoc:900:14)\n    at unknown (https://example.invalid/private)";
      w.dispatchEvent(new w.ErrorEvent("error", { error: err, message: err.message, lineno: 900 }));
      w.dispatchEvent(
        Object.assign(new w.Event("unhandledrejection"), { reason: new w.Error("async error") }),
      );
      const out = sent.filter((x) => x.type !== "ready");
      assert.deepEqual(
        out.map((e) => e.kind),
        ["console", "error", "promise"],
      );
      assert.match(String(out[1].stack), /save · index.html:\d+:14/);
      assert.doesNotMatch(
        JSON.stringify(out),
        /form input|must not read|storage-only|irrelevant|attention|private/,
      );
      for (let i = 0; i < 75; i++) w.console.error("msg" + i);
      assert.equal(sent.filter((e) => e.type !== "ready").length, 50);
    } finally {
      close();
    }
  },
);
test(
  "launch probes also capture console.error, and a form without submit is a warning",
  { timeout: 3000 },
  async () => {
    const { w, sent, close } = await frame(
      true,
      '<form><input required><input required><button type="button">取消</button></form>',
    );
    try {
      assert.equal(
        (sent.find((m) => m.type === "ready")!.audit as { missingSubmit: number }).missingSubmit,
        1,
      );
      w.console.error("bad startup");
      assert.equal(sent.at(-1)?.message, "bad startup");
      w.localStorage.setItem("test", "xyz");
      assert.ok(!sent.some((m) => m.type === "write"));
    } finally {
      close();
    }
  },
);
test("host bounds, filters and deduplicates runtime diagnostics and prepares a versioned draft", () => {
  let entries: ConsoleEntry[] = [];
  assert.equal(readFault({ type: "write", message: "not a log" }), undefined);
  assert.equal(readFault({ type: "problem", message: {} }), undefined);
  for (let i = 0; i < 65; i++) {
    const item = readFault({
      type: "console",
      message:
        i +
        " token=fixture-secret hello@example.org https://example.test/detail?test=1 " +
        "X".repeat(800),
      stack: "at x " + "a".repeat(900),
    })!;
    entries = addFault(entries, item);
    assert.equal(addFault(entries, item), entries);
  }
  assert.equal(entries.length, 50);
  assert.equal(entries[0].message.length, 450);
  const prompt = repairPrompt(entries, 7);
  assert.match(prompt, /v7.*运行错误/);
  assert.match(prompt, /at x/);
  assert.ok(prompt.length < 3000);
  assert.doesNotMatch(prompt, /fixture-secret|hello@example|https:|detail\?/);
});
const out = { type: "code" as const, html: "" };
test("filtered deletion uses original positions even for duplicate values; group resets are scoped", () => {
  const snapshot = {
    a: JSON.stringify(["same", "other", "same"]),
    b: JSON.stringify({ tasks: [{ id: 1 }, { id: 2 }], tags: ["home"], theme: "dark" }),
    c: "plain",
  };
  const groups = readGroups(snapshot, out);
  const top = groups.find((g) => g.key === "a")!;
  assert.deepEqual(matchingIndexes(top, "same"), [0, 2]);
  assert.deepEqual(editGroup(snapshot, top, 2), { a: '["same","other"]' });
  assert.deepEqual(editGroup(snapshot, top), { a: "[]" });
  assert.equal(snapshot.a, '["same","other","same"]');
  const nested = groups.find((g) => g.sub === "tasks")!;
  assert.deepEqual(JSON.parse(editGroup(snapshot, nested).b!), {
    tasks: [],
    tags: ["home"],
    theme: "dark",
  });
  assert.throws(() => editGroup(snapshot, groups.find((g) => g.key === "b" && !g.array)!));
  assert.throws(() => editGroup(snapshot, top, -1));
  assert.throws(() => editGroup({ ...snapshot, a: "[]" }, top, 0));
  assert.deepEqual(editGroup(snapshot, groups.find((g) => g.key === "c")!), { c: null });
});
test("group changes preserve uncommon keys and refuse lossy numeric conversions", () => {
  const snapshot = { a: '{"__proto__":[2,3],"other":3}', b: "[123456789123456789123,2]" };
  const [nested, top] = readGroups(snapshot, out);
  assert.equal(editGroup(snapshot, nested, 0).a, '{"__proto__":[3],"other":3}');
  assert.throws(() => editGroup(snapshot, top, 1), /超长数字/);
});
