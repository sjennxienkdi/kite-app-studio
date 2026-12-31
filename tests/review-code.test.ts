import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReview } from "../lib/agent/review";
import { messages } from "../server/agent/instructions";

test("code review accepts fenced JSON and drops unverifiable evidence", () => {
  const source = 'button.addEventListener("click", save); localStorage.setItem("draft", value);';
  const payload = {
    summary: "有一个需要确认的问题",
    findings: [
      {
        severity: "medium",
        title: "保存无反馈",
        evidence: 'localStorage.setItem("draft", value)',
        risk: "用户不知道是否保存",
        fix: "显示保存状态",
        verify: "刷新后观察提示",
      },
      {
        severity: "high",
        title: "无依据",
        evidence: 'fetch("/secret")',
        risk: "x",
        fix: "y",
        verify: "z",
      },
    ],
  };
  const review = parseReview("```json\n" + JSON.stringify(payload) + "\n```", source);
  assert.equal(review.findings.length, 1);
  assert.equal(review.findings[0].severity, "medium");
});

test("review requests receive a read-only source prompt", () => {
  const request = {
    model: "auto/gpt-6.2-sol",
    task: "review" as const,
    prompt: "审查",
    style: "auto" as const,
    previous: "<html></html>",
  };
  const result = messages(request);
  assert.match(String(result[0].content), /只读代码审查员/);
  assert.match(String(result[1].content), /source/);
});
