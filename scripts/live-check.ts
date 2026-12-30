// Explicit opt-in. Only the fixed, synthetic prompt below goes to the configured model.
// No project state, account details or model output are logged or evaluated.
import { loadEnvironment, providerFromEnv } from "../server/config";
import { askProvider } from "../server/agent/provider";
import { planApp } from "../lib/agent/planner";
import { proposal, refine } from "../lib/agent/compose";
import { parseDocument, checkHTML } from "../lib/agent/code";
import type { ModelRequest } from "../lib/domain/protocol";

async function check() {
  loadEnvironment();
  const provider = providerFromEnv();
  if (!provider) throw new Error("尚未配置 OPENAI_BASE_URL 和 OPENAI_MODEL。");
  const mode = process.argv.includes("--code") ? "code" : "compose";
  const prompt =
    mode === "compose"
      ? "做一个待办清单，能添加、编辑、完成任务，按优先级筛选，蓝色主题。"
      : "做一个中文双队记分牌。点击对应的分数加分，可撤销并记住比分。用简洁的内联样式，不超过 200 行。";
  const draft = planApp({ prompt, style: "auto", scores: {} });
  const req: ModelRequest = {
    model: provider.model,
    task: mode,
    style: "auto",
    prompt,
    previous: mode === "compose" ? proposal(draft.plan, false) : undefined,
  };
  const before = Date.now();
  let first = 0,
    output = "";
  for await (const chunk of askProvider(provider, req, AbortSignal.timeout(200000))) {
    if (!output) first = Date.now() - before;
    output += chunk;
  }
  if (mode === "compose") {
    const result = refine(draft, output, prompt, "auto", false);
    if (!result || result.plan.sections[0].kind !== "tasks")
      throw new Error("模型没有为清单选择结构化生成。");
  } else {
    const result = parseDocument(output);
    checkHTML(result.html);
    if (!result.html.includes("localStorage")) throw new Error("模型没有生成持久化逻辑。");
  }
  console.log({
    mode,
    model: provider.model,
    firstTextMs: first,
    totalMs: Date.now() - before,
    characters: output.length,
    ok: true,
  });
}
check().catch((err: Error) => {
  console.error(
    "模型检查未通过。" +
      (err.name === "SyntaxError" || err.name === "ZodError"
        ? "响应格式不符合约定。"
        : err.message.slice(0, 120)),
  );
  process.exitCode = 1;
});
