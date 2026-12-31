import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM, VirtualConsole } from "jsdom";
import { buildHTML, modules, type ModuleSource } from "../lib/renderer/build";
import { checkHTML } from "../lib/agent/code";
import { makeSection } from "../lib/agent/catalog";
import { planApp } from "../lib/agent/planner";
import { readSheet } from "../lib/agent/import";
import { kinds, type Blueprint, type Section } from "../lib/domain/blueprint";

const runtime = (name: string) =>
  readFileSync(new URL("../lib/renderer/runtime/" + name, import.meta.url), "utf8");
const files = Object.fromEntries(
  modules.map((name) => [name, { js: runtime(name + ".js"), css: runtime(name + ".css") }]),
) as ModuleSource;
const from = (...sections: Section[]): Blueprint => ({
  schema: 1,
  name: sections[0].title,
  accent: "#2266cc",
  look: "clean",
  sections,
});
const code = (plan: Blueprint) => buildHTML(plan, files);

// Only run our checked-in module code here. Never execute model or uploaded
// code in the test process. Generated code is probed in an isolated iframe.
function mount(plan: Blueprint, seed: Record<string, string> = {}, localDate?: string) {
  const jsErrors: string[] = [];
  const console = new VirtualConsole();
  console.on("jsdomError", (e) => jsErrors.push(String(e)));
  const html = code(plan);
  checkHTML(html);
  const dom = new JSDOM(html, {
    url: "https://kite.test/",
    runScripts: "dangerously",
    virtualConsole: console,
    beforeParse(window) {
      if (localDate) {
        const NativeDate = window.Date;
        window.Date = class extends NativeDate {
          constructor(value?: string | number) {
            super(value ?? localDate!);
          }
        } as DateConstructor;
      }
      for (const [key, value] of Object.entries(seed)) window.localStorage.setItem(key, value);
      window.HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
      window.HTMLDialogElement.prototype.close = function () {
        this.open = false;
      };
      window.HTMLCanvasElement.prototype.getContext = (() => ({
        fillRect() {},
        fillStyle: "",
      })) as unknown as HTMLCanvasElement["getContext"];
    },
  });
  const { document, localStorage } = dom.window;
  const match = (label: string) =>
    Array.from(document.querySelectorAll("button")).find(
      (el) => el.getAttribute("aria-label") === label || el.textContent === label,
    );
  const click = (label: string) => {
    const button = match(label);
    assert.ok(
      button,
      "button " + label + " in " + document.querySelector("main")?.textContent?.slice(0, 210),
    );
    button.click();
    assert.deepEqual(jsErrors, []);
  };
  function change(label: string, value: string) {
    const el = document.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      'input[aria-label="' +
        label +
        '"],select[aria-label="' +
        label +
        '"],textarea[aria-label="' +
        label +
        '"]',
    );
    assert.ok(el, label);
    el.value = value;
    for (const name of ["input", "change"])
      el.dispatchEvent(new dom.window.Event(name, { bubbles: true }));
    assert.deepEqual(jsErrors, []);
  }
  function close() {
    dom.window.close();
    assert.deepEqual(jsErrors, []);
  }
  return { document, localStorage, match, click, change, close };
}

for (const kind of kinds)
  test("compiled " + kind + " starts with a visible main section and interactive controls", () => {
    const fixture = mount(from(makeSection(kind)));
    try {
      assert.ok(fixture.document.querySelector("main")?.textContent?.trim());
      assert.ok(fixture.document.querySelector("main button"));
    } finally {
      fixture.close();
    }
  });
test("hostile strings remain data in names, subtitle, script JSON and imported cells", () => {
  const row = makeSection("tasks");
  const text = '</script><img src="x" onerror="oops()">\u2028 & ';
  row.title = text;
  row.subtitle = text;
  row.rows = [{ title: text }];
  const app = from(row);
  const doc = code(app);
  assert.equal(doc.match(/<\/script>/g)?.length, 1);
  assert.ok(!doc.includes('<img src="x"'));
  const fixture = mount(app);
  try {
    assert.equal(fixture.document.querySelector("h1")?.textContent, text.trim());
    assert.equal(fixture.document.querySelector("img"), null);
    assert.equal(fixture.document.querySelector(".row-title")?.textContent, text);
  } finally {
    fixture.close();
  }
});
test("task CRUD, filtering, delete/undo and board conversion preserve completion state", () => {
  const plan = from(makeSection("tasks"));
  const a = mount(plan);
  let stored = "";
  try {
    a.click("添加任务");
    a.change("任务名称", "准备材料");
    a.change("优先级", "紧急");
    a.click("确认添加");
    a.change("优先级筛选", "紧急");
    assert.equal(a.document.querySelectorAll(".item").length, 1);
    a.click("删除准备材料");
    assert.equal(a.document.querySelectorAll(".item").length, 0);
    a.click("撤销");
    a.click("编辑准备材料");
    a.change("任务名称", "准备材料 2");
    a.click("保存修改");
    const check = a.document.querySelector<HTMLButtonElement>(
      '[role=checkbox][aria-label="准备材料 2"]',
    )!;
    check.click();
    assert.equal(
      a.document.querySelector('[role=checkbox][aria-label="准备材料 2"]')?.getAttribute("aria-checked"),
      "true",
    );
    stored = a.localStorage.getItem("kite:records:tasks")!;
    assert.equal(JSON.parse(stored).length, 5);
  } finally {
    a.close();
  }
  const board = planApp({ prompt: "改成看板布局", scores: {}, style: "auto", previous: plan }).plan;
  const b = mount(board, { "kite:records:tasks": stored });
  try {
    const select = b.document.querySelector<HTMLSelectElement>('[aria-label="移动准备材料 2"]');
    assert.equal(select?.value, "已完成");
    b.change("移动准备材料 2", "进行中");
    const row = JSON.parse(b.localStorage.getItem("kite:records:tasks")!)[0];
    assert.equal(row.done, false);
    assert.equal(row.stage, "进行中");
  } finally {
    b.close();
  }
});
test("identical imported data is never treated as a disposable example", () => {
  const sheet = readSheet("员工,状态,数量\n阿林,完成,1\n小川,审批,3", "测试.csv");
  const p = planApp({ prompt: "制作数据表格", sheet, style: "auto", scores: {} }).plan;
  const f = mount(p);
  try {
    assert.ok(!f.match("清除示例"));
    assert.equal(f.document.querySelectorAll("tbody tr").length, 2);
    assert.ok(f.document.querySelector("main")?.textContent?.includes("审批"));
    f.change("搜索记录", "阿林");
    assert.equal(f.document.querySelectorAll("tbody tr").length, 1);
    assert.ok(!f.document.querySelector("main")?.textContent?.includes("NaN"));
  } finally {
    f.close();
  }
});
test("reading sample averages filled scores and keeps status editable while filtering", () => {
  const text = readFileSync(new URL("../examples/reading.csv", import.meta.url), "utf8");
  const sheet = readSheet(text, "reading.csv");
  const p = planApp({
    prompt: "根据这份表格做一个管理工具，支持搜索、统计和导出 CSV。",
    sheet,
    style: "auto",
    scores: {},
  }).plan;
  const f = mount(p);
  try {
    const stats = () => f.document.querySelector(".stats")!.textContent!;
    assert.match(stats(), /平均评分4\.5/);
    assert.match(stats(), /已填写 4 \/ 5 条/);
    assert.equal(f.document.querySelectorAll(".bar-col").length, 4);
    f.change("阅读状态筛选", "想读");
    assert.equal(f.document.querySelectorAll("tbody tr").length, 1);
    assert.match(stats(), /平均评分—/);
    assert.equal(f.document.querySelectorAll(".bar-col").length, 0);
    f.click("编辑海底两万里");
    f.change("评分", "0");
    f.change("阅读状态", "读书会");
    f.click("保存修改");
    f.change("阅读状态筛选", "读书会");
    assert.equal(f.document.querySelectorAll("tbody tr").length, 1);
    assert.match(stats(), /平均评分0/);
    f.click("删除海底两万里");
    assert.equal(f.document.querySelectorAll("tbody tr").length, 4);
    f.click("撤销");
    assert.equal(f.document.querySelectorAll("tbody tr").length, 5);
  } finally {
    f.close();
  }
});
test("a list and timer compose into one document without losing state on tab switch", () => {
  const p = from(makeSection("tasks"), makeSection("focus"));
  const f = mount(p);
  try {
    f.click(p.sections[1].title);
    f.click("开始专注");
    f.click("暂停");
    f.click("时长设置");
    f.change("专注分钟", "12");
    f.click("保存设置");
    assert.equal(f.document.querySelector(".clock-text")?.textContent, "12:00");
    f.click(p.sections[0].title);
    f.click(p.sections[1].title);
    assert.equal(f.document.querySelector(".clock-text")?.textContent, "12:00");
  } finally {
    f.close();
  }
});
test("a cart updates totals, creates only a local order, then empties", () => {
  const f = mount(from(makeSection("shop")));
  try {
    f.click("加入黄油可颂");
    f.click("加入海盐卷");
    f.click("查看购物袋");
    assert.match(f.document.querySelector("dialog")!.textContent!, /30\.00/);
    f.click("增加海盐卷");
    f.click("确认模拟下单");
    assert.equal(JSON.parse(f.localStorage.getItem("kite:shop:orders")!)[0].amount, 42);
    assert.equal(f.localStorage.getItem("kite:shop:cart"), "{}");
    f.click("订单");
    assert.match(f.document.querySelector("dialog")!.textContent!, /海盐卷 × 2/);
  } finally {
    f.close();
  }
});
test("calculator persists history and handles division by zero without executing user strings", () => {
  const f = mount(from(makeSection("calculator")));
  try {
    for (const t of ["0", ".", "1", "＋", "0", ".", "2", "="]) f.click(t);
    assert.equal(f.document.querySelector("output")?.textContent, "0.3");
    for (const t of ["÷", "0", "="]) f.click(t);
    assert.equal(f.document.querySelector("output")?.textContent, "0");
    assert.match(f.document.body.textContent!, /结果无效/);
  } finally {
    f.close();
  }
});

test("CSV edits preserve mixed formats and multiline values in unrelated columns", () => {
  const sheet = readSheet(
    '名称,编号,日期,金额,时间,其他\n样品,001,12/31,待确认,明天,"目录\n第 3 页"',
    "设备.csv",
  );
  const p = planApp({ prompt: "管理物品，按表格展示", sheet, style: "auto", scores: {} }).plan;
  const f = mount(p);
  try {
    f.click("编辑样品");
    f.change("名称", "样品甲");
    f.click("保存修改");
    const row = JSON.parse(f.localStorage.getItem("kite:records:generic")!)[0];
    assert.deepEqual(
      p.sections[0].fields.map((field) => row[field.key]),
      ["样品甲", ...sheet.rows[0].slice(1)],
    );
  } finally {
    f.close();
  }
});

test("CSV board uses existing stage options and falls back to a separate stage when absent", () => {
  for (const [src, expected] of [
    ["需求,状态\n改色,排队\n校对,上线", "上线"],
    ["需求,细节\n改色,蓝色\n校对,措辞", "进行中"],
  ]) {
    const sheet = readSheet(src, "工作.csv");
    const p = planApp({ prompt: "做成一个可拖动的看板", sheet, style: "auto", scores: {} }).plan;
    const f = mount(p);
    try {
      assert.equal(p.sections[0].view, "board");
      f.change("移动改色", expected);
      const row = JSON.parse(f.localStorage.getItem("kite:records:generic")!)[0];
      assert.equal(row.stage, expected);
    } finally {
      f.close();
    }
  }
});

test("a spoken budget change takes precedence over the manual budget from another plan", () => {
  const before = from(makeSection("ledger"));
  const key = "kite:records:ledger:budget";
  const original = mount(before);
  let saved = "";
  try {
    original.click("设置月度预算");
    original.change("每月预算", "3777");
    original.click("保存预算");
    saved = original.localStorage.getItem(key)!;
  } finally {
    original.close();
  }
  const styled = planApp({ prompt: "改为深色", scores: {}, style: "auto", previous: before }).plan;
  const after = planApp({ prompt: "预算改为 6800 元", scores: {}, style: "auto", previous: styled }).plan;
  for (const [plan, expected] of [
    [styled, /3,777\.00/],
    [after, /6,800\.00/],
    [before, /3,777\.00/],
  ] as const) {
    const f = mount(plan, { [key]: saved });
    try {
      assert.match(f.document.querySelector("main")!.textContent!, expected);
    } finally {
      f.close();
    }
  }
});

test("weekly board includes real additions and completions across a year boundary, independent of filters", () => {
  const plan = planApp({
    prompt: "团队周报与任务追踪，按关键词和状态筛选，并统计各状态数量",
    style: "auto",
    scores: {},
  }).plan;
  const key = "kite:records:kanban";
  const legacy = [{ id: "old", title: "已归档事项", owner: "安", stage: "已完成", date: "2026-12-31" }];
  const a = mount(plan, { [key]: JSON.stringify(legacy) }, "2026-12-31T18:00:00");
  let rows = "";
  try {
    for (const [title, owner] of [
      ["确认报价", "蓝"],
      ["核对库存", "禾"],
    ]) {
      a.click("添加任务");
      a.change("任务名称", title);
      a.change("负责人", owner);
      a.click("确认添加");
    }
    a.change("移动确认报价", "已完成");
    a.change("移动核对库存", "进行中");
    a.change("状态筛选", "进行中");
    assert.equal(a.document.querySelectorAll(".column").length, 1);
    assert.doesNotMatch(a.document.querySelector(".board")!.textContent!, /确认报价/);
    a.click("本周周报");
    const pane = a.document.querySelector(".weekly-report")!;
    assert.match(pane.textContent!, /2026-12-28 至 2027-01-03/);
    assert.match(pane.textContent!, /本周新增2本周完成1进行中1待开始0/);
    assert.match(pane.textContent!, /确认报价/);
    assert.match(pane.textContent!, /蓝本周完成 1 · 未完成 0/);
    assert.doesNotMatch(pane.textContent!, /已归档事项/);
    a.click("任务看板");
    a.click("重置筛选");
    a.change("负责人筛选", "禾");
    assert.equal(a.document.querySelectorAll(".board .item-card").length, 1);
    rows = a.localStorage.getItem(key)!;
  } finally {
    a.close();
  }
  const b = mount(plan, { [key]: rows }, "2027-01-03T12:00:00");
  try {
    b.click("本周周报");
    assert.match(b.document.querySelector(".weekly-report")!.textContent!, /本周新增2本周完成1/);
    b.click("任务看板");
    b.change("移动确认报价", "待开始");
    b.click("本周周报");
    assert.match(
      b.document.querySelector(".weekly-report")!.textContent!,
      /本周新增2本周完成0进行中1待开始1/,
    );
  } finally {
    b.close();
  }
  const c = mount(plan, { [key]: rows }, "2027-01-04T00:01:00");
  try {
    c.click("本周周报");
    assert.match(
      c.document.querySelector(".weekly-report")!.textContent!,
      /本周新增0本周完成0进行中1待开始0/,
    );
  } finally {
    c.close();
  }
});

test("3d scene objects, selection, editing and persistence work in the sandbox", () => {
  const scene = planApp({
    prompt: "做一个参数化 3D 建模工作台，添加立方体和球体，拖动旋转并导出 OBJ",
    style: "auto",
    scores: {},
  }).plan;
  const a = mount(scene);
  try {
    assert.equal(a.document.querySelectorAll(".part-select option").length, 3);
    a.click("添加球体");
    assert.equal(a.document.querySelectorAll(".part-select option").length, 4);
    const saved = JSON.parse(a.localStorage.getItem("kite:scene3d:scene3d")!);
    assert.equal(saved.objects.length, 4);
    assert.equal(saved.objects.at(-1).type, "sphere");
    assert.equal(
      (a.document.querySelector(".part-select select") as HTMLSelectElement).selectedOptions[0]
        .textContent,
      "新球体 · 球体",
    );
    a.click("删除对象");
    assert.equal(JSON.parse(a.localStorage.getItem("kite:scene3d:scene3d")!).objects.length, 3);
  } finally {
    a.close();
  }
});

const sceneKey = "kite:scene3d:scene3d";
function scenePlan(subject: string) {
  return planApp({ prompt: "创建参数化三维" + subject, style: "auto", scores: {} }).plan;
}
test("keyboard groups, undo and redo, array edits, multiple poses and light levels survive reload", () => {
  const plan = scenePlan("机械键盘");
  const a = mount(plan);
  let saved = "";
  try {
    const state = () => JSON.parse(a.localStorage.getItem(sceneKey)!);
    const key = (id: string) => state().objects.find((p: { id: string }) => p.id === id);
    assert.match(a.document.querySelector(".mesh-count")!.textContent!, /79 实体/);
    a.change("键盘倾角", "12");
    a.change("灯光亮度", "72");
    a.click("保存方案 A");
    assert.equal(JSON.parse(a.localStorage.getItem(sceneKey)!).bookmarkNames.A, "方案 A");
    a.click("重命名方案 A");
    a.change("方案名称", "深海蓝评审方案");
    a.click("保存名称");
    assert.equal(JSON.parse(a.localStorage.getItem(sceneKey)!).bookmarkNames.A, "深海蓝评审方案");
    a.change("选择部件", "digits");
    a.document.querySelector<HTMLInputElement>(".tint-group input")!.click();
    a.click("配色 #078679");
    assert.equal(key("digits").color, "#078679");
    assert.equal(key("alpha2").color, "#078679");
    assert.notEqual(key("enter").color, "#078679");
    a.change("阵列数量", "9");
    a.click("应用阵列");
    assert.equal(key("digits").repeat.count, 9);
    a.click("撤销上一步");
    assert.equal(key("digits").repeat.count, 12);
    a.click("重做");
    assert.equal(key("digits").repeat.count, 9);
    a.click("复制部件");
    assert.equal(state().objects.length, 24);
    assert.equal(state().joints.find((j: { name: string }) => j.name === "键盘倾角").parts.length, 24);
    a.click("删除对象");
    assert.equal(state().joints.find((j: { name: string }) => j.name === "键盘倾角").parts.length, 23);
    a.change("键盘倾角", "20");
    a.click("保存方案 B");
    a.click("切换到方案 A");
    assert.equal(state().angles.键盘倾角, 12);
    assert.equal(key("digits").repeat.count, 12);
    saved = a.localStorage.getItem(sceneKey)!;
  } finally {
    a.close();
  }
  const b = mount(plan, { [sceneKey]: saved });
  try {
    b.click("切换到方案 B");
    const result = JSON.parse(b.localStorage.getItem(sceneKey)!);
    assert.equal(result.angles.键盘倾角, 20);
    assert.equal(result.brightness, 72);
    assert.equal(result.objects.find((p: { id: string }) => p.id === "digits").repeat.count, 9);
  } finally {
    b.close();
  }
});
test("new versions patch only changed axes, preserve manual parts, local joint settings and independent snapshots", () => {
  const plan = scenePlan("台灯");
  const old = mount(plan);
  let saved = "";
  try {
    old.change("选择部件", "base");
    old.change("尺寸X", "3.2");
    old.change("灯臂角度", "16");
    old.click("添加球体");
    old.change("对象名称", "手动加的球体");
    old.click("保存方案 A");
    saved = old.localStorage.getItem(sceneKey)!;
  } finally {
    old.close();
  }
  const revised = structuredClone(plan);
  const scene = revised.sections[0].scene!;
  scene.objects.find((o) => o.id === "shade")!.color = "#1234A7";
  scene.objects.find((o) => o.id === "base")!.size[2] = 3;
  const newer = mount(revised, { [sceneKey]: saved });
  try {
    const read = () => JSON.parse(newer.localStorage.getItem(sceneKey)!);
    assert.deepEqual(read().objects.find((p: { id: string }) => p.id === "base").size, [3.2, 0.25, 3]);
    assert.equal(read().objects[0].color, "#1234A7");
    assert.equal(read().angles.灯臂角度, 16);
    assert.equal(read().objects.at(-1).name, "手动加的球体");
    newer.click("切换到方案 A");
    assert.equal(read().objects[0].color, plan.sections[0].scene!.objects[0].color);
    newer.click("撤销上一步");
    assert.equal(read().objects[0].color, "#1234A7");
  } finally {
    newer.close();
  }
});
