import { generateStream } from "../api";
import { loadState } from "../state";
import { type BuildInput, modelName } from "../ui/Composer";
import type { Revision, StorageState } from "../../lib/domain/blueprint";
import { infer } from "../../lib/agent/semantic";
import { planApp, type PlanResult } from "../../lib/agent/planner";
import { metadata, checkHTML, parseDocument, stripMeta } from "../../lib/agent/code";
import { proposal, refine } from "../../lib/agent/compose";
import { compile } from "../../lib/renderer";
import { probe } from "../../lib/renderer/sandbox";

export type Step = "understand" | "plan" | "code" | "check" | "repair" | "save";
export type Progress = {
  step: Step;
  source?: string;
  name?: string;
  summary?: string;
  detail?: string;
  outputSize?: number;
};
interface Context {
  input: BuildInput;
  previous?: Revision;
  projectId: string;
  models: string[];
  signal: AbortSignal;
  update: (value: Progress) => void;
}

async function inspect(source: string, signal: AbortSignal, seed: StorageState) {
  checkHTML(source);
  signal.throwIfAborted();
  await probe(source, signal, seed);
}

export async function createRevision(ctx: Context): Promise<{ name: string; version: Revision }> {
  const { input, signal, previous, projectId, models, update } = ctx;
  const { prompt, style, sheet } = input;
  const revision = () => ({ request: prompt, id: crypto.randomUUID(), created: Date.now() });
  const auto = input.model === "auto",
    local = input.model === "local";
  const model = auto ? models.find((m) => !["auto", "local"].includes(m)) : input.model;
  const plan = previous?.output.type === "app" ? previous.output.plan : undefined;
  const seed = previous ? await loadState(projectId) : {};
  const notes: string[] = [];
  signal.throwIfAborted();
  if ((local || auto) && (!previous || plan)) {
    update({ step: "understand", detail: "正在分析意图与页面需求" });
    const scores = await infer(prompt, signal);
    if (!scores) notes.push("语义模型加载较慢，本次使用文字匹配选择功能。");
    let draft: PlanResult | undefined;
    try {
      draft = planApp({ prompt, style, scores: scores ?? {}, previous: plan, sheet });
    } catch (err) {
      if (local) throw err;
    }
    // Unknown behavior is delegated to the general code tool. A user-provided
    // sheet stays local only if the user explicitly selected the on-device mode.
    if (draft && (local || draft.plan.sections[0].kind !== "generic" || sheet)) {
      let generated = draft;
      let chosen: "model" | "bge" | "lite" = scores ? "bge" : "lite";
      let useTool = true;
      if (auto && model) {
        update({
          step: "plan",
          name: draft.plan.name,
          detail: "为「" + draft.plan.name + "」规划功能和数据",
        });
        try {
          const raw = await generateStream(
            {
              task: "compose",
              prompt,
              style,
              model,
              sheet,
              previous: proposal(draft.plan, !!previous, !!sheet),
            },
            AbortSignal.any([signal, AbortSignal.timeout(38000)]),
            (chunk) =>
              update({
                step: "plan",
                name: draft!.plan.name,
                detail: "正在确认页面结构与交互",
                outputSize: chunk.length,
              }),
          );
          const adjusted = refine(draft, raw, prompt, style, !!previous);
          if (!adjusted) useTool = false;
          else {
            generated = sheet ? { ...adjusted, plan: draft.plan, summary: draft.summary } : adjusted;
            chosen = "model";
          }
        } catch (e) {
          signal.throwIfAborted();
          if (e instanceof SyntaxError || (e as Error).name === "ZodError") useTool = false;
          else
            notes.push(
              (e as Error).name === "TimeoutError"
                ? "模型规划超过 38 秒，已用端侧引擎完成本次生成。"
                : "模型服务暂不可用，已用端侧引擎完成本次生成。",
            );
        }
      }
      if (useTool) {
        const output = { type: "app" as const, plan: generated.plan };
        const html = compile(output);
        update({
          step: "code",
          name: output.plan.name,
          source: html,
          detail: "已组合 " + output.plan.sections.length + " 个页面，生成单文件应用",
        });
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        update({ step: "check", name: output.plan.name, source: html, detail: "正在检查脚本并试运行" });
        await inspect(html, signal, seed);
        return {
          name: output.plan.name,
          version: {
            ...revision(),
            engine: chosen,
            output,
            modelName: chosen === "model" ? modelName(model!) + " · 智能生成" : undefined,
            summary: generated.summary,
            notes: [...notes, ...generated.notes],
          },
        };
      }
    }
  }
  if (local) throw new Error("当前应用使用了自定义源码，请选择智能模式或大模型继续修改。");
  if (!model) throw new Error("请检查本机模型服务配置。");
  const before = previous ? compile(previous.output) : undefined;
  let source = before,
    diagnostic: string | undefined;
  for (let attempt = 0; attempt <= 1; attempt++) {
    const step = attempt === 0 ? "code" : "repair";
    const detail =
      attempt === 0
        ? previous
          ? "正在基于当前版本修改代码"
          : "正在编写应用代码"
        : "启动检查发现问题，正在修复";
    update({ step, detail, source: "" });
    let lastTime = 0;
    const raw = await generateStream(
      { task: "code", model, prompt, style, sheet, previous: source, diagnostic },
      signal,
      (chunk) => {
        const now = performance.now();
        if (now - lastTime < 120) return;
        lastTime = now;
        update({ step, detail, ...metadata(chunk), source: stripMeta(chunk), outputSize: chunk.length });
      },
    );
    try {
      const parsed = parseDocument(raw, source);
      source = parsed.html;
      update({
        step: "check",
        name: parsed.name,
        summary: parsed.summary,
        source,
        detail: "检查页面结构、脚本语法与启动状态",
      });
      await inspect(source, signal, seed);
      if (attempt > 0) notes.push("启动检查发现问题，已自动修复并重新运行。");
      return {
        name: parsed.name,
        version: {
          ...revision(),
          summary: parsed.summary,
          engine: "model",
          modelName: modelName(model),
          output: { type: "code", html: source },
          notes,
        },
      };
    } catch (e) {
      signal.throwIfAborted();
      diagnostic = (e as Error).message.slice(0, 1300);
      if (attempt === 1) throw new Error("自动修复后仍未通过检查。" + diagnostic);
      if (!source && stripMeta(raw).includes("<html")) source = stripMeta(raw).slice(0, 180000);
    }
  }
  throw new Error("生成未完成。");
}
