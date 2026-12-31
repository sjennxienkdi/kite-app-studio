import { test } from "node:test";
import assert from "node:assert/strict";
import { parseExplanation, followUpPrompt } from "../lib/agent/review";
import { generationSchema } from "../lib/domain/protocol";
import { messages } from "../server/agent/instructions";
const html =
  "<body>\r\n  <button>存为 A</button>\r\n  <script>\r\n    const keep = (v) =>\r\n      localStorage.setItem('scene', v);\r\n    render(); render();\r\n  </script>\r\n</body>";
const fixture = JSON.stringify({
  answer: "点存为 A 可以保存设置。",
  references: [
    { title: "保存方法", evidence: "const keep = (v) => localStorage.setItem('scene', v);" },
    { title: "可重复片段", evidence: "render();" },
    { title: "不存在", evidence: "saveToServer()" },
  ],
  verify: ["点击存为 A 后刷新。"],
  followups: ["如何切换？"],
});
test("read-only answers resolve evidence against the saved document, never guessed line numbers", () => {
  const reply = parseExplanation(fixture, html);
  assert.equal(reply.references.length, 2);
  assert.equal(reply.references[0].line, 4);
  assert.equal(reply.references[1].line, undefined);
  assert.deepEqual(parseExplanation(fixture, "<div>other app</div>").references, []);
  assert.throws(() => parseExplanation('{"answer":"test","references":[],"edits":[]}', html));
  assert.throws(() => parseExplanation("not a structured answer", html));
});
test("the read-only model prompt omits attachments and repair diagnostics and limits follow-ups", () => {
  const previous = { question: "数据在哪里？", result: parseExplanation(fixture, html) };
  const next = followUpPrompt("换手机后呢？", previous);
  assert.ok(next.includes(previous.question) && next.includes(previous.result.answer));
  assert.ok(!next.includes("keep =") && !next.includes("如何切换"));
  assert.equal(followUpPrompt("本次问题"), "本次问题");
  const req = generationSchema.parse({
    task: "explain",
    model: "test",
    style: "auto",
    previous: html,
    prompt: next,
    diagnostic: "SECRET-DIAGNOSTIC",
    sheet: { filename: "PRIVATE-SHEET", columns: ["name"], rows: [["SAMPLE-ROW"]] },
  });
  const msg = messages(req);
  assert.match(msg[0].content, /只读问答/);
  assert.equal(JSON.parse(msg[1].content).source, html);
  assert.doesNotMatch(JSON.stringify(msg), /SECRET-DIAGNOSTIC|PRIVATE-SHEET|SAMPLE-ROW/);
  assert.ok(
    followUpPrompt("甲".repeat(600), {
      question: "乙".repeat(600),
      result: { ...previous.result, answer: "丙".repeat(2200) },
    }).length <= 3000,
  );
});
