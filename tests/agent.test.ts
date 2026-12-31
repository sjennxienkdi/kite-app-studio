import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planApp } from "../lib/agent/planner";
import { refine, proposal } from "../lib/agent/compose";
import { rankIntents, route } from "../lib/agent/router";
import { readSheet } from "../lib/agent/import";
import { extractTitle } from "../lib/agent/style";
import { applyPatch, checkHTML, parseDocument } from "../lib/agent/code";
import { kinds, blueprintSchema, type Blueprint, type Scores } from "../lib/domain/blueprint";
import { ideas, samplePlan, samples } from "../app/home/samples";
import { makeSection } from "../lib/agent/catalog";

const plan = (prompt: string, previous?: Blueprint) =>
  planApp({ prompt, previous, style: "auto", scores: {} });
const first = (prompt: string, previous?: Blueprint) => plan(prompt, previous).plan.sections[0];

test("the device encoder uses its checked-in weights and a matching intent index", async () => {
  const folder = new URL("../public/model/", import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, folder));
  const binary = (file: string) => Uint8Array.from(read(file)).buffer;
  const { createEncoder, similarities } = await import(new URL("bge.mjs", folder).href);
  const encode = createEncoder(
    JSON.parse(read("vocab.json").toString()),
    binary("lexicon.q4"),
    binary("encoder.q4"),
  );
  const vectors = new Float32Array(binary("intents.f32")),
    labels = JSON.parse(read("intents.json").toString());
  assert.equal(labels.length * 512, vectors.length);
  const corpus = JSON.parse(
    readFileSync(new URL("../lib/agent/intents.json", import.meta.url), "utf8"),
  ) as Record<string, string[]>;
  assert.deepEqual(new Set(labels), new Set(kinds));
  assert.deepEqual(
    labels,
    Object.entries(corpus).flatMap(([k, examples]) => examples.map(() => k)),
  );
  for (const [prompt, expected] of [
    ["番茄时钟，专心学习", "focus"],
    ["记录每天花了多少钱", "ledger"],
    ["管理所有客户的联系方式", "contacts"],
    ["用三维几何搭一盏可以调节角度的桌灯", "scene3d"],
  ]) {
    const v = encode(prompt);
    assert.equal(v.length, 512);
    assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-5);
    const scores: Scores = similarities(v, vectors, labels);
    assert.equal(
      route(prompt, scores),
      expected,
      prompt + " " + JSON.stringify(rankIntents(prompt, scores).slice(0, 2)),
    );
  }
});

test("gallery projects and all homepage shortcuts point to the correct product", () => {
  for (const sample of samples)
    assert.equal(blueprintSchema.parse(samplePlan(sample)).sections[0].kind, sample.kind);
  const expected = [
    "tasks",
    "ledger",
    "focus",
    "scene3d",
    "habit",
    "kanban",
    "reading",
    "memory",
    "shop",
    "journal",
    "picker",
    "drawing",
    "gallery",
    "scene3d",
    "scene3d",
    "kanban",
  ];
  ideas.flat().forEach(({ text }, i) => assert.equal(first(text).kind, expected[i], text));
});
test("the planner composes multiple pages, prefers explicit settings and preserves the input on edit", () => {
  const v1 = plan(
    "做一个名为「星辰」的待办清单，加一个番茄钟页面，专注 45 分钟，休息 8 分钟，深色模式",
  ).plan;
  assert.equal(v1.name, "星辰");
  assert.equal(v1.look, "dark");
  assert.equal(v1.sections.length, 2);
  const focus = v1.sections.find((s) => s.kind === "focus");
  assert.equal(focus?.options.minutes, 45);
  assert.equal(focus?.options.rest, 8);
  const copy = structuredClone(v1);
  const v2 = plan("给待办清单换成薄荷绿色，增加负责人字段和 CSV 导出", v1).plan;
  assert.equal(v2.accent, "#119978");
  const task = v2.sections.find((s) => s.kind === "tasks")!;
  assert.equal(task.options.export, true);
  assert.equal(task.fields.filter((f) => f.label === "负责人").length, 1);
  assert.deepEqual(copy, v1);
  const v3 = plan("移除番茄钟页面", v2).plan;
  assert.deepEqual(
    v3.sections.map((s) => s.kind),
    ["tasks"],
  );
  assert.equal(first("改成看板布局", v3).view, "board");
  assert.throws(() => plan("来点灵感", v3), /没有识别/);
});
test("custom choices, actual initial entries, empty data, budget and visual override", () => {
  const tasks = first("做一个清单式待办，分类分为家人、工作、运动，支持搜索");
  assert.deepEqual(tasks.fields.find((f) => f.key === "category")?.options, ["家人", "工作", "运动"]);
  const habit = first("习惯打卡，习惯包括喝水、早睡、运动");
  assert.equal(habit.initialData, "specified");
  assert.deepEqual(
    habit.rows.map((r) => r.title),
    ["喝水", "早睡", "运动"],
  );
  assert.deepEqual(first("做一个待办清单，不要示例数据").rows, []);
  assert.equal(first("记账本，每月预算为 3500 元").options.budget, 3500);
  assert.equal(planApp({ prompt: "做一个深色记账应用", style: "paper", scores: {} }).plan.look, "paper");
  assert.equal(extractTitle("制作一个叫做「桥」的应用"), "桥");
});
test("offline collaboration requests prefer a board and do not invent aggregate quantity fields", () => {
  const prompt =
    "做一个团队周报与任务追踪工具，可以新增任务、设置负责人和优先级、切换状态（待开始/进行中/已完成）、按关键词和状态筛选，并统计各状态数量，所有任务数据需要持久化保存。";
  const result = first(prompt);
  assert.equal(result.kind, "kanban");
  assert.equal(result.view, "board");
  assert.ok(result.fields.some((field) => field.label === "负责人"));
  assert.ok(result.fields.some((field) => field.label === "优先级"));
  assert.ok(result.fields.some((field) => field.label === "状态"));
  assert.ok(!result.fields.some((field) => field.label === "数量"));
  assert.deepEqual(result.rows, []);
  assert.match(result.subtitle, /协作重点/);
});
test("non-catalog requests can create custom fields, with independent keys and validation", () => {
  const app = first("做一个宠物寄养登记表，字段包括宠物名字、天数、价格、电话、备注，支持搜索和导出");
  assert.equal(app.fields[0].key, "title");
  assert.deepEqual(
    app.fields.map((x) => x.type),
    ["text", "number", "number", "tel", "textarea"],
  );
  assert.equal(app.options.export, true);
  const custom = first("电影清单，支持搜索");
  assert.equal(custom.item, "电影");
  const v1 = plan("做一个待办清单").plan;
  const v2 = plan("新增一列客户昵称字段", v1).plan;
  assert.ok(v2.sections[0].fields.some((f) => f.label === "客户昵称"));
  const v3 = plan("删除客户昵称字段", v2).plan;
  assert.ok(!v3.sections[0].fields.some((f) => f.label === "客户昵称"));
});
test("CSV handles escaped quotes, embedded delimiters and newlines, and empty end cells", () => {
  const sheet = readSheet(
    '\uFEFF姓名,状态,票数,备注\r\n甲,参加,3,"一,二""三""\r\n四"\r\n乙,请假,0,',
    "参会.csv",
  );
  assert.equal(sheet.rows[0].at(-1), '一,二"三"\n四');
  assert.equal(sheet.rows[1].at(-1), "");
  const plan = planApp({ prompt: "做成数据表", scores: {}, style: "auto", sheet }).plan;
  const page = plan.sections[0];
  assert.equal(page.initialData, "imported");
  assert.equal(page.title, "参会");
  assert.equal(page.fields[2].type, "number");
  assert.equal(page.options.export, true);
  assert.equal(page.rows[0].title, "甲");
  assert.ok(!proposal(plan, false, true).includes("请假"));
  assert.deepEqual(readSheet("姓名\t备注\n甲\t", "表格.tsv").rows, [["甲", ""]]);
  for (const bad of [
    "a,a\n1,2",
    "a,b\n1",
    'a,b\n1,"x',
    "a,b\n" + "1,2\n".repeat(51),
    "a\n" + "x".repeat(3001),
    "a\n" + "x".repeat(65000),
  ])
    assert.throws(() => readSheet(bad, "test.csv"));
});
test("compose control flow validates model responses and protects existing data", () => {
  const draft = plan("做一个蓝色待办清单");
  const data = JSON.stringify({
    tool: "compose",
    name: "秋日",
    accent: "#999999",
    summary: "开始记录",
    rows: [["午间散步", "未知分类", "普通", "not a date"]],
  });
  const result = refine(draft, data, "做一个蓝色待办清单", "auto", false)!;
  assert.equal(result.plan.name, "秋日");
  assert.equal(result.plan.accent, "#2862e4");
  assert.equal(result.plan.sections[0].rows[0].date, "@0");
  assert.equal(result.plan.sections[0].rows[0].category, "工作");
  assert.deepEqual(refine(draft, data, "编辑", "auto", true)?.plan, draft.plan);
  assert.equal(refine(draft, '{"tool":"code"}', "", "auto", false), null);
  assert.throws(() => refine(draft, '{"tool":"compose","accent":"url(example)"}', "", "auto", false));
  assert.throws(() => refine(draft, '{"tool":"bad"}', "", "auto", false));
});
test("model document parser tolerates fences and performs exact, unique replacements", () => {
  const src = "<html><head><title>App</title></head><body><button>一</button></body></html>";
  const meta = '<kite-meta>{"name":"计数","summary":"按一下"}</kite-meta>\n';
  const parsed = parseDocument(meta + "\x60\x60\x60html\n" + src + "\n\x60\x60\x60");
  assert.equal(parsed.html, src);
  assert.equal(parsed.name, "计数");
  assert.equal(
    parseDocument(meta + '<kite-patch>[{"find":"一","replace":"二"}]</kite-patch>', src).html,
    src.replace("一", "二"),
  );
  assert.throws(() => applyPatch(src, '[{"find":"button","replace":"x"}]'), /唯一/);
  assert.throws(() => applyPatch(src, '[{"find":"missing","replace":"x"}]'), /唯一/);
  assert.throws(() => parseDocument(src, src), /变化/);
  assert.throws(() => parseDocument("oops"), /完整/);
  assert.throws(() => parseDocument("<kite-patch>[]</kite-patch>"), /首版/);
  for (const bad of [
    "<script>const a = ;</script>",
    '<script src="a"></script>',
    "<iframe></iframe>",
    '<meta http-equiv="refresh" content="3">',
    '<link rel="stylesheet" href="http://x">',
  ]) {
    assert.throws(() => checkHTML(src.replace("</body>", bad + "</body>")), bad);
  }
  assert.doesNotThrow(() => checkHTML(src));
});
test("untrusted plans cannot override reserved fields or repeat page IDs", () => {
  const page = makeSection("tasks"),
    valid = plan("待办清单").plan;
  assert.equal(blueprintSchema.safeParse({ ...valid, sections: [page, page] }).success, false);
  for (const key of ["__proto__", "constructor", "example", "done", "id", "star", "checks", "title"]) {
    const sample = { ...page, fields: [...page.fields, { key, type: "text", label: "不合法" }] };
    assert.equal(blueprintSchema.safeParse({ ...valid, sections: [sample] }).success, false, key);
  }
});

test("a style or layout request keeps the current app, only a clear product switch replaces it", () => {
  const old = plan("给我一个阅读清单，支持评分").plan;
  const dark = plan("换成一个深色主题", old).plan;
  assert.deepEqual(dark.sections, old.sections);
  assert.equal(dark.name, old.name);
  assert.equal(dark.look, "dark");
  assert.equal(first("改成一个看板布局", dark).kind, "reading");
  assert.equal(first("改成一个看板布局", dark).view, "board");
  assert.equal(first("改成一个记账本", dark).kind, "ledger");
  assert.equal(first("重新做一个专注计时器", dark).kind, "focus");
});

test("compound edits keep fields, features and pages independent", () => {
  const old = plan("做一个任务清单，不要搜索").plan;
  const edit = plan("改成深色，加一个标签字段和番茄钟，开启搜索和 CSV 导出", old);
  const [tasks, focus] = edit.plan.sections;
  assert.equal(edit.plan.look, "dark");
  assert.equal(tasks.kind, "tasks");
  assert.equal(focus.kind, "focus");
  assert.equal(tasks.options.export, true);
  assert.equal(tasks.options.search, true);
  assert.deepEqual(
    tasks.fields.map((f) => f.label),
    ["任务名称", "分类", "优先级", "截止日期", "标签"],
  );
  assert.deepEqual(
    focus.fields.map((f) => f.label),
    ["名称"],
  );
  assert.match(edit.summary, /标签/);
  assert.match(edit.summary, /CSV/);
  const clean = plan("移除番茄钟，再添加一个难度字段并关闭搜索", edit.plan);
  assert.equal(clean.plan.sections.length, 1);
  assert.equal(clean.plan.sections[0].fields.at(-1)?.label, "难度");
  assert.equal(clean.plan.sections[0].options.search, false);
  const two = plan("加一个独立看板页面", old).plan;
  assert.equal(two.sections[0].view, "list");
  assert.equal(two.sections[1].view, "board");
});

test("removing a custom column must never recycle its stored values under a different label", () => {
  const a = plan("给我做一个项目看板").plan;
  const b = plan("增加难度字段，并增加一个工时字段", a).plan;
  const key = b.sections[0].fields.find((f) => f.label === "难度")!.key;
  const c = plan("删掉难度字段", b);
  const d = plan("添加评分字段", c.plan).plan;
  assert.ok(!d.sections[0].fields.some((f) => f.key === key));
  assert.match(c.summary, /移除.*难度/);
  const e = plan("把工时字段改名为耗时", d).plan;
  assert.equal(
    e.sections[0].fields.find((f) => f.label === "耗时")?.key,
    b.sections[0].fields.find((f) => f.label === "工时")?.key,
  );
});

test("budgets accept spacing, currency and edit verbs; unrelated apps do not claim budget changes", () => {
  const a = plan("做一个记账本，预算 3000 元").plan;
  assert.equal(a.sections[0].options.budget, 3000);
  const b = plan("把预算改到 ￥4,200.50 元", a);
  assert.equal(b.plan.sections[0].options.budget, 4200.5);
  assert.match(b.summary, /4200.5/);
  assert.equal(JSON.parse(proposal(b.plan, true)).pages[0].budget, 4200.5);
  assert.equal(first("月度预算调整为 0 元", b.plan).options.budget, 0);
  assert.throws(() => plan("预算改为 6000 元", plan("今日待办清单").plan), /没有识别/);
});

test("compose edit summaries only report changes actually made to the plan", () => {
  const change = plan("改成深色", plan("做待办清单").plan);
  const draft = refine(
    change,
    JSON.stringify({ tool: "compose", summary: "已开通短信和推送提醒" }),
    "改成深色",
    "auto",
    true,
  )!;
  assert.equal(draft.summary, change.summary);
});

test("a ledger keeps its identity through a combined budget, column, timer and dark board edit", () => {
  const a = plan("家庭月度记账本，预算 3000 元，支持搜索和 CSV 导出").plan;
  assert.equal(a.sections[0].options.budget, 3000);
  const b = plan("加一个番茄钟，并把预算设为 2500 元、新增支付方式字段", a);
  assert.deepEqual(
    b.plan.sections.map((s) => s.kind),
    ["ledger", "focus"],
  );
  assert.equal(b.plan.sections[0].options.budget, 2500);
  assert.deepEqual(
    b.plan.sections[0].fields.slice(-1).map((f) => f.label),
    ["支付方式"],
  );
  assert.match(b.summary, /支付方式/);
  assert.match(b.summary, /2500/);
  const c = plan("把这个页面换成一个深色看板", b.plan).plan;
  assert.equal(c.look, "dark");
  assert.deepEqual(
    c.sections.map((s) => s.id),
    a.sections.map((s) => s.id).concat("focus"),
  );
  assert.equal(c.sections[0].view, "board");
  assert.equal(c.sections[0].options.budget, 2500);
  assert.equal(c.sections[0].fields.at(-1)?.key, b.plan.sections[0].fields.at(-1)?.key);
  const d = plan("不需要统计概览，同时支持微信支付", c);
  assert.equal(d.plan.sections[0].options.stats, false);
  assert.match(d.notes.join(""), /支付/);
});

test("changing only the rest interval in a multi-part edit keeps focus duration", () => {
  const a = plan("番茄钟，专注 40 分钟，休息 5 分钟").plan;
  const b = first("休息改成 10 分钟，同时换成深色", a);
  assert.equal(b.options.rest, 10);
  assert.equal(b.options.minutes, 40);
  assert.equal(first("改成 8 分钟休息，背景使用海景", a).options.minutes, 40);
});

test("structural cues do not hijack unrelated tools and metrics do not erase input quantities", () => {
  assert.equal(first("做一个阅读清单，切换状态并按状态筛选").kind, "reading");
  assert.equal(first("做一个客户管理，设置负责人，按阶段和状态筛选").kind, "contacts");
  assert.equal(first("做一个库存管理，记录商品、数量、单价，并统计各类数量").kind, "inventory");
  assert.ok(
    first("做登记表，字段为商品、数量、单价，并统计各类数量").fields.some((f) => f.label === "数量"),
  );
  assert.equal(first("我的待办清单，标注负责人").kind, "tasks");
  const project = plan(
    "团队周报与任务追踪，可以设置负责人和优先级、切换状态、按关键词筛选，并统计各状态数量",
  ).plan;
  assert.equal(project.sections[0].options.weekly, true);
  assert.equal(project.sections.length, 1);
  assert.equal(first("关闭周报", project).options.weekly, false);
  assert.equal(first("做项目管理看板，初始任务为检查接口、确认清单").rows.length, 2);
});

test("3d requests select the local parametric scene workspace", () => {
  const app = first("做一个参数化 3D 建模工作台，支持添加立方体、球体和圆柱体，拖动旋转并导出 OBJ");
  assert.equal(app.kind, "scene3d");
  assert.equal(app.view, "special");
  assert.equal(app.title, "立体场景工作台");
});
