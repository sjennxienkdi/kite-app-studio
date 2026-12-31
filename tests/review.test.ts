import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceAnswers, confirmBrief, readBrief } from "../lib/agent/brief";
import { StudioStore } from "../server/store";
import { commitSchema, reviewChangeSchema } from "../lib/domain/protocol";
import { reviewItems, inspectionPrompt } from "../app/studio/review";
import { readGroups, cells, groupCSV, searchRows, dataTitle } from "../app/studio/data";
import { recoverSession } from "../app/studio/queue";
import { layoutResult } from "../app/studio/release";
import type { Revision } from "../lib/domain/blueprint";

const source = { type: "code", html: "<html><body>Test</body></html>" } as const;
const spec = readBrief(
  JSON.stringify({
    title: "周末店铺",
    goal: "记录订单",
    features: ["点击确认后生成订单", "根据状态搜索"],
    design: "蓝色",
    questions: [
      { label: "布局", choices: ["列表", "卡片"] },
      { label: "附加选项", choices: ["导出", "打印"], multiple: true },
    ],
  }),
);
const responses = [
  ["列表", "卡片"],
  ["打印", "无效选项", "导出"],
];
const approved = confirmBrief("做一个订单面板", spec, responses, "显示合计", "端侧草案");
function revision(): Revision {
  return {
    id: crypto.randomUUID(),
    request: "做一个订单面板",
    created: Date.now(),
    engine: "model",
    summary: "新建",
    output: source,
  };
}
test("the brief retains just the selected valid answers with single/multiple cardinality", () => {
  assert.deepEqual(choiceAnswers(spec, responses), ["列表", "导出、打印"]);
  assert.deepEqual(approved.decisions, [
    { question: "布局", answer: "列表" },
    { question: "附加选项", answer: "导出、打印" },
  ]);
  assert.deepEqual(confirmBrief("想法", spec, [], "", "本机").decisions, []);
  assert.throws(() => confirmBrief(" ", spec, [], "", "本机"));
  const job = {
    id: crypto.randomUUID(),
    input: { prompt: "做一个订单面板", style: "auto", model: "local", brief: approved },
  };
  assert.deepEqual(
    recoverSession(JSON.stringify({ active: job, first: true, draft: "", items: [] })).active?.input
      .brief,
    approved,
  );
});
test("acceptance observations belong to one revision and survive a reload without changing app data", () => {
  const db = new StudioStore(":memory:");
  try {
    const id = crypto.randomUUID(),
      v1 = { ...revision(), brief: approved };
    db.commit(commitSchema.parse({ id, name: "订单", base: null, revision: v1 }));
    const change = reviewChangeSchema.parse({ revisionId: v1.id, key: "feature0", checked: true });
    assert.deepEqual(db.review(id, change), ["feature0"]);
    assert.deepEqual(db.review(id, change), ["feature0"]);
    assert.equal(db.snapshot(id).version, 0);
    assert.deepEqual(db.project(id).checked, ["feature0"]);
    assert.deepEqual(db.review(id, { ...change, checked: false }), []);
    assert.deepEqual(db.review(id, change), ["feature0"]);
    const other = db.importCopy(db.backup(id));
    assert.deepEqual(db.project(other.id).versions[0].brief, approved);
    assert.equal(db.project(other.id).checked, undefined);
    assert.throws(() => db.review(other.id, change), /刷新/);
    db.commit({ id, name: "订单", base: v1.id, revision: revision() });
    assert.throws(() => db.review(id, change), /刷新/);
    assert.equal(db.project(id).checked, undefined);
    db.archive(id, true);
    assert.throws(() => db.review(id, change), /回收站/);
    assert.equal(reviewChangeSchema.safeParse({ ...change, key: "other" }).success, false);
  } finally {
    db.close();
  }
});
test("new versions carry the original acceptance goals plus the latest change", () => {
  const v = { ...revision(), brief: approved };
  const v2 = { ...revision(), request: "增加搜索\n\n【点选修改】选中元素 <p>\n页面位置 body>p" };
  const goals = reviewItems([v, v2]);
  assert.deepEqual(
    goals.map((x) => x.key),
    ["request", "feature0", "feature1", "choice0", "choice1", "extra", "save", "mobile"],
  );
  assert.equal(goals[0].title, "增加搜索");
  for (const g of goals)
    assert.ok(reviewChangeSchema.safeParse({ revisionId: v.id, key: g.key, checked: false }).success);
  assert.match(
    inspectionPrompt(goals[1].title, "  无法提交  ", 2),
    /v2.*\n期望行为：点击确认后生成订单\n实际情况：无法提交/,
  );
  assert.deepEqual(reviewItems([]), []);
});
test("data explorer groups nested arrays and preserves independent scalar settings", () => {
  const groups = readGroups(
    {
      list: JSON.stringify({
        pets: [
          { name: "团子", fee: 300 },
          { name: "演示二", fee: 42 },
        ],
        logs: [{ message: "到店" }],
        selected: 1,
      }),
      theme: "light",
    },
    source,
  );
  assert.equal(groups.length, 4);
  assert.equal(groups[0].rows.length, 2);
  assert.equal(dataTitle(groups[0].rows[0], 0), "团子");
  assert.equal(searchRows(groups[0], "团").length, 1);
  assert.equal(searchRows(groups[0], "其他").length, 0);
  assert.deepEqual(groups.at(-1)?.rows, ["light"]);
  assert.throws(() => groupCSV(groups[0], ["not an object"]), /JSON/);
});
test("data CSV preserves quoting, neutralizes formulas and handles untrusted object names", () => {
  const group = readGroups(
    {
      data: '[{"name":"=2+3","amount":-12,"extra":"a,b","__proto__":"@test"},{"name":"a\\"b","extra":" +cmd","a":"\\n=3"}]'.replace(
        'a"b',
        'a\\"b',
      ),
    },
    source,
  )[0];
  const file = groupCSV(group, group.rows);
  assert.ok(file.startsWith('\uFEFF"名称","金额"'));
  assert.ok(
    file.includes('"\'=2+3"') &&
      file.includes('"-12"') &&
      file.includes('"a,b"') &&
      file.includes('"a""b"'),
  );
  assert.ok(file.includes('"\'@test"') && file.includes('"\' +cmd"'));
  assert.equal(cells({ done: true }, {})[0].text, "是");
});
test("a potential missing form action is a review warning and not a failed build", () => {
  const check = layoutResult({
    viewport: 375,
    contentWidth: 375,
    brokenImages: 0,
    audit: { forms: 1, missingSubmit: 1, controls: 1 },
  });
  assert.equal(check.level, "warning");
  assert.match(check.detail, /提交入口/);
});
