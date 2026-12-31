import type { Revision } from "../../lib/domain/blueprint";
import { outlineFromPlan } from "../../lib/agent/brief";

export type ReviewItem = { key: string; title: string; action?: "mobile" | "save" };
export function reviewItems(versions: Revision[]): ReviewItem[] {
  const current = versions.at(-1);
  if (!current) return [];
  const first = versions[0],
    brief = first.brief,
    output = current.output;
  const items: ReviewItem[] = [];
  const add = (key: string, title: string) => {
    if (title && !items.some((i) => i.title === title)) items.push({ key, title });
  };
  const request = current.request.split("【点选修改】")[0].trim();
  if (current !== first || (!brief && output.type === "code"))
    add("request", request.length > 200 ? request.slice(0, 195) + "…" : request);
  if (brief) {
    brief.features.forEach((f, i) => add("feature" + i, f));
    brief.decisions.forEach((d, i) => add("choice" + i, d.answer));
    if (brief.extra) add("extra", brief.extra);
  } else if (output.type === "app") {
    outlineFromPlan(output.plan)
      .features.slice(0, 10)
      .forEach((f, i) => add("feature" + i, f));
  }
  items.push(
    { key: "save", title: "操作后重新加载预览，核对要保留的数据", action: "save" },
    { key: "mobile", title: "在手机宽度下走一遍主要流程", action: "mobile" },
  );
  return items;
}

export function inspectionPrompt(item: string, details: string, version: number) {
  return [
    "请修复 v" + version + " 的这个问题，保持其他功能和已保存的数据不变。",
    "期望行为：" + item.trim(),
    "实际情况：" + details.trim(),
  ].join("\n");
}
export const submitWarning = "表单里没有找到明确的提交入口。请核对是否可以保存，或是否已经自动保存。";
