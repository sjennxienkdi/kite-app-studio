import assert from "node:assert/strict";
import { test } from "node:test";
import { applyPatch, parseDocument, readChanges, checkHTML } from "../lib/agent/code";
import { messages } from "../server/agent/instructions";
import { generationDeadline, generationLimits } from "../server/agent/deadline";
import { buildBriefPrompt, outlineFromPlan, readBrief } from "../lib/agent/brief";
import { planApp } from "../lib/agent/planner";
import { recoverSession } from "../app/studio/queue";
import { selectionPrompt, type PickedElement } from "../lib/domain/visual";
import { generationSchema } from "../lib/domain/protocol";

const src =
  "<!doctype html>\n<html><head><style>body{color:red}</style></head>\n<body>\n<button>保存</button><script>let saved = false;</script>\n</body></html>";
const prompt = "在保存后允许撤销，增加状态提示和记录统计";
const payload = { model: "model", task: "code", style: "auto", prompt, previous: src } as const;
const patchStart = "<<<<<<" + "< SEARCH";
const patchEnd = ">>>>>>>" + " REPLACE";
const changes = [
  patchStart,
  "</style>",
  "=======",
  "button{color:blue}",
  "</style>",
  patchEnd,
  patchStart,
  "<button>保存</button>",
  "=======",
  '<button aria-label="保存一次">保存并返回</button>',
  patchEnd,
].join("\n");
test("all ordinary follow-ups request edits instead of a full rewrite, repair and explicit redesign stay supported", () => {
  assert.match(messages(payload)[0].content, /<<<<<<< SEARCH/);
  assert.match(messages(payload)[1].content, /let saved/);
  assert.doesNotMatch(messages({ ...payload, diagnostic: "missing HTML" })[0].content, /<<<<<<< SEARCH/);
  assert.doesNotMatch(messages({ ...payload, prompt: "从头重做这个项目" })[0].content, /<<<<<<< SEARCH/);
  assert.doesNotMatch(messages({ ...payload, previous: undefined })[0].content, /<<<<<<< SEARCH/);
});
test("CSV downloads have an offline contract and a localized runtime error asks for a targeted fix", () => {
  for (const previous of [src, undefined]) {
    const request = messages({ ...payload, previous, prompt: "导出 CSV" });
    assert.match(request[0].content, /URL\.createObjectURL/);
    assert.match(request[0].content, /a\.download/);
  }
  for (const diagnostic of ["初始化异常 · ReferenceError", "脚本语法错误：Unexpected token"]) {
    const request = messages({ ...payload, diagnostic });
    assert.match(request[0].content, /<<<<<<< SEARCH/);
    assert.match(request[1].content, /精确补丁/);
  }
  assert.doesNotMatch(
    messages({ ...payload, diagnostic: "代码补丁匹配失败" })[0].content,
    /<<<<<<< SEARCH/,
  );
});
test("verbatim search blocks patch exact multi-line text and preserve the rest of the file", () => {
  const doc = parseDocument(
    '<kite-meta>{"name":"记事"}</kite-meta>\n<kite-patch>\n' + changes + "\n</kite-patch>",
    src,
  );
  assert.equal(doc.changes, 2);
  checkHTML(doc.html);
  assert.equal(
    doc.html,
    src
      .replace("</style>", "button{color:blue}\n</style>")
      .replace("<button>保存", '<button aria-label="保存一次">保存并返回'),
  );
  assert.equal(applyPatch(src.replace(/\n/g, "\r\n"), changes).replace(/\r/g, ""), doc.html);
  const remove = "<<<<<<< SEARCH\n<button>保存</button>\n=======\n>>>>>>> REPLACE";
  assert.equal(applyPatch(src, remove), src.replace("<button>保存</button>", ""));
});
test("incomplete, repeated, ambiguous or unrecognized edits never return a partially updated document", () => {
  for (const unsafe of [
    changes + "\nignored",
    changes.slice(0, -9),
    changes.replace("保存", "不存在"),
    changes.replace("<button>保存</button>", "html"),
    changes + "\n" + changes,
  ]) {
    assert.throws(() => applyPatch(src, unsafe));
  }
  assert.throws(() => parseDocument("<kite-patch>" + src, src), /不完整/);
  assert.throws(() => readChanges("[]"));
});
test("active model output is allowed past 200 seconds, but first text, stalls and total time are bounded", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const parent = new AbortController();
  const job = generationDeadline(parent.signal);
  for (let i = 0; i < 5; i++) {
    t.mock.timers.tick(60_000);
    job.progress();
  }
  assert.equal(job.signal.aborted, false);
  t.mock.timers.tick(generationLimits.idle + 1);
  assert.equal(job.signal.aborted, true);
  assert.match(job.message, /输出中断/);
  const start = generationDeadline(parent.signal);
  t.mock.timers.tick(generationLimits.first + 1);
  assert.match(start.message, /首次/);
  const long = generationDeadline(parent.signal);
  for (let i = 0; i < 11; i++) {
    t.mock.timers.tick(60_000);
    long.progress();
  }
  assert.match(long.message, /上限/);
  const cancel = generationDeadline(parent.signal);
  parent.abort();
  assert.equal(cancel.signal.aborted, true);
  assert.equal(cancel.message, "");
});
test("brief planning receives column names without the filename, table contents or prior code", () => {
  const input = generationSchema.parse({
    ...payload,
    task: "brief",
    sheet: { filename: "sample.csv", columns: ["书名", "评分"], rows: [["private-value", "5"]] },
  });
  const text = messages(input)[1].content;
  assert.deepEqual(JSON.parse(text).columns, ["书名", "评分"]);
  assert.doesNotMatch(text, /sample\.csv|private-value|saved =/);
});
test("model plans are validated, optional choices deduplicated and empty replies rejected", () => {
  const plan = {
    title: "我的书",
    goal: "管理书架",
    design: "复古",
    features: ["打分", "打分"],
    questions: [{ label: "刻度", choices: ["五星", "五星"] }],
  };
  const result = readBrief(JSON.stringify(plan));
  assert.deepEqual(result.features, ["打分"]);
  assert.equal(result.questions.length, 0);
  assert.throws(() => readBrief(JSON.stringify({ ...plan, title: "" })));
  assert.throws(() => readBrief(JSON.stringify({ ...plan, features: [] })));
  assert.throws(() => readBrief("<b>invalid</b>"));
});
test("editing a plan keeps intent and explicitly chosen name, flags, layout and color", () => {
  const request = "做一个叫「老名字」的待办清单，蓝色主题";
  const draft = planApp({ prompt: request, style: "auto", scores: {} }).plan;
  const brief = outlineFromPlan(draft);
  brief.title = "书架旁的任务";
  brief.design = "复古气质，主题色 #235b41";
  brief.features.push("需要记录和阅读相关的任务");
  const value = buildBriefPrompt(request, brief, ["卡片布局", "开启 CSV 导出"], "增加负责人字段");
  const changed = planApp({ prompt: value, style: "auto", scores: {} }).plan;
  assert.equal(changed.sections.length, 1);
  assert.equal(changed.sections[0].kind, "tasks");
  assert.equal(changed.name, brief.title);
  assert.equal(changed.accent, "#235b41");
  assert.equal(changed.look, "paper");
  assert.equal(changed.sections[0].view, "cards");
  assert.equal(changed.sections[0].options.export, true);
  assert.ok(changed.sections[0].fields.some((f) => f.label === "负责人"));
});
test("local plans don't lose the uploaded rows when a layout choice is applied", () => {
  const sheet = {
    filename: "小馆.csv",
    columns: ["品名", "数量"],
    rows: [
      ["面包", "12"],
      ["蛋糕", "3"],
    ],
  };
  const initial = {
    prompt: "根据这份表格做一个管理工具，支持搜索、统计和导出 CSV。",
    scores: {},
    style: "auto" as const,
    sheet,
  };
  const plan = planApp(initial).plan;
  const spec = outlineFromPlan(plan);
  const ready = planApp({
    ...initial,
    prompt: buildBriefPrompt(initial.prompt, spec, ["表格布局"], ""),
  }).plan;
  assert.equal(ready.sections[0].view, "table");
  assert.deepEqual(ready.sections[0].rows, plan.sections[0].rows);
  assert.equal(ready.sections[0].initialData, "imported");
});
test("element prompts keep dynamic data out and identify the right selection scope", () => {
  const element: PickedElement = {
    path: "body>div>button:nth-of-type(1)",
    group: "body>div>button",
    tag: "button",
    matches: 3,
    label: "private-record",
    literal: "private-record",
    color: "#000000",
    backgroundColor: null,
    fontSize: 16,
    fontWeight: 400,
    textAlign: "left",
    borderRadius: 0,
  };
  const text = selectionPrompt(element, false, undefined, "点击后确认");
  assert.doesNotMatch(text, /private-record/);
  assert.ok(text.includes(element.path));
  const similar = selectionPrompt(element, true, "发送", "点击后确认");
  assert.doesNotMatch(similar, /nth-of-type/);
  assert.match(similar, /发送/);
  assert.throws(() =>
    selectionPrompt({ ...element, path: "body{display:none}" }, false, undefined, "test"),
  );
});
test("failed steps and precise reasons survive a reload without retrying an already saved job", () => {
  const id = crypto.randomUUID();
  const input = { prompt, model: "auto", style: "auto" };
  const issue = {
    id,
    model: "auto",
    prompt,
    reason: "启动失败",
    stopped: false,
    events: [
      { step: "code", elapsed: 192000, chars: 12345 },
      { step: "check", elapsed: 240 },
    ],
    time: 100000,
  };
  const data = JSON.stringify({
    active: { input, id },
    draft: prompt,
    items: [],
    first: false,
    failures: [issue],
  });
  assert.deepEqual(recoverSession(data).failures, [issue]);
  assert.deepEqual(recoverSession(data, [id]).failures, []);
  assert.equal(recoverSession(data, [id]).active, undefined);
});

test("brief recommends only safe defaults and keeps specialist local gaps explicit", async () => {
  const draft = planApp({
    prompt: "手冲咖啡冲煮记录本，记录研磨度和风味评分",
    scores: {},
    style: "auto",
  }).plan;
  const { outlineFromPlan, recommendedAnswers } = await import("../lib/agent/brief");
  const brief = outlineFromPlan(draft, "手冲咖啡冲煮记录本，记录研磨度和风味评分");
  assert.deepEqual(
    recommendedAnswers(brief),
    brief.questions.map((q) => (/公开|上传|删除|同步/.test(q.label) ? [] : [q.choices[0]])),
  );
});
