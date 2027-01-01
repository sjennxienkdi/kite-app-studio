import { reviewMarker } from "../../lib/agent/review";
import { generateStream } from "../api";
import { loadState } from "../state";
import { type BuildInput, modelName } from "../ui/Composer";
import type { Activity, Revision, StorageState } from "../../lib/domain/blueprint";
import { infer } from "../../lib/agent/semantic";
import { planApp, type PlanResult } from "../../lib/agent/planner";
import { metadata, checkHTML, parseDocument, stripMeta } from "../../lib/agent/code";
import { proposal, refine } from "../../lib/agent/compose";
import { generateScene, sceneRoute } from "../../lib/agent/modelScene";
import { selectedMarker } from "../../lib/domain/visual";
import { compile } from "../../lib/renderer";
import { probe } from "../../lib/renderer/sandbox";

export type Step = Activity["step"];
export type Progress = {
  step: Step;
  route?: Activity["route"];
  pages?: number;
  changes?: number;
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

async function inspect(source: string, signal: AbortSignal, seed: StorageState, notes: string[]) {
  checkHTML(source);
  signal.throwIfAborted();
  const result = await probe(source, signal, seed);
  if (result.layoutNotice) notes.push(result.layoutNotice);
}

export async function createRevision(ctx: Context): Promise<{ name: string; version: Revision }> {
  const { input, signal, previous, projectId, models, update } = ctx;
  const { prompt, style, sheet } = input;
  const revision = () => ({
    request: prompt,
    id: crypto.randomUUID(),
    created: Date.now(),
    brief: input.brief,
  });
  const auto = input.model === "auto",
    local = input.model === "local";
  const model = auto ? models.find((m) => !["auto", "local"].includes(m)) : input.model;
  const plan = previous?.output.type === "app" ? previous.output.plan : undefined;
  const seed = previous ? await loadState(projectId) : {};
  const notes: string[] = [];
  signal.throwIfAborted();
  const fixing =
    !!previous && (prompt.includes(reviewMarker) || /请修复 v\d+ 预览中的运行错误/.test(prompt));
  if (fixing && local) throw Error("修复运行错误需要智能模式。也可以打开代码手动修改。");
  const targeted = !!previous && (prompt.includes(selectedMarker) || fixing);
  if (targeted && local)
    throw new Error("点选修改交互需要大模型。请切换到智能模式，或用点选编辑直接改文字和样式。");
  const route = !targeted && !sheet && (!previous || plan) ? sceneRoute(prompt, plan) : "normal";
  let custom = route === "code";
  if (!local && route === "scene" && model) {
    update({ step: "understand", detail: "正在识别造型、材质与关节" });
    update({ step: "plan", detail: plan ? "读取当前版本的模型结构" : "规划三维结构与交互" });
    const scene = await generateScene({
      model,
      prompt,
      style,
      previous: plan,
      signal,
      request: async (req) => {
        const step = req.diagnostic ? "repair" : "code";
        const detail = req.diagnostic
          ? "校验发现问题，正在修正场景参数"
          : plan
            ? "正在局部调整模型部件"
            : "正在生成参数化部件与关节";
        update({ step, detail });
        let last = 0;
        return generateStream(req, signal, (chunk) => {
          if (performance.now() - last < 100) return;
          last = performance.now();
          update({ step, detail, outputSize: chunk.length });
        });
      },
      inspect: async (generated) => {
        const source = compile({ type: "app", plan: generated.plan });
        const section = generated.plan.sections[0].scene!;
        update({
          step: "check",
          source,
          name: generated.plan.name,
          detail:
            "正在试运行 " + section.objects.length + " 个部件与 " + section.joints.length + " 个关节",
        });
        await inspect(source, signal, seed, notes);
      },
    });
    if (scene) {
      if (scene.repaired) notes.push("第一次生成未通过校验，已修正并重新试运行。");
      return {
        name: scene.plan.name,
        version: {
          ...revision(),
          engine: "model",
          modelName: modelName(model) + " · 三维建模",
          summary: scene.summary,
          output: { type: "app", plan: scene.plan },
          notes,
        },
      };
    }
    custom = true;
    update({ step: "plan", route: "custom", detail: "需要定制交互，转入编程" });
  }
  if ((local || (auto && !custom)) && !targeted && (!previous || plan)) {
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
      if (auto && model && (!useTool || chosen !== "model")) {
        update({
          step: "plan",
          route: useTool ? "fallback" : "custom",
          detail: useTool ? "切换到端侧组合" : "转入定制编程",
        });
      }
      if (useTool) {
        const output = { type: "app" as const, plan: generated.plan };
        const html = compile(output);
        update({
          step: "code",
          name: output.plan.name,
          source: html,
          pages: output.plan.sections.length,
          detail: "已组合 " + output.plan.sections.length + " 个页面，生成单文件应用",
        });
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        signal.throwIfAborted();
        update({ step: "check", name: output.plan.name, source: html, detail: "正在检查脚本并试运行" });
        await inspect(html, signal, seed, notes);
        return {
          name: output.plan.name,
          version: {
            ...revision(),
            engine: chosen,
            output,
            modelName: chosen === "model" ? modelName(model!) + " · 智能生成" : undefined,
            summary: generated.summary,
            notes: [...notes, ...generated.notes].slice(0, 8),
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
          ? "正在定位需要修改的代码"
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
        const source = stripMeta(chunk);
        update({
          step,
          detail: source.startsWith("<kite-patch>") ? "正在编写局部修改" : detail,
          ...metadata(chunk),
          source,
          outputSize: chunk.length,
        });
      },
    );
    update({ step, detail, ...metadata(raw), source: stripMeta(raw), outputSize: raw.length });
    try {
      const parsed = parseDocument(raw, source);
      source = parsed.html;
      if (parsed.changes)
        update({
          step,
          changes: parsed.changes,
          detail: "已应用 " + parsed.changes + " 处局部修改",
          source: stripMeta(raw),
        });
      if (before && before.trim() === source.trim()) throw Error("没有检测到新的代码变化。");
      update({
        step: "check",
        name: parsed.name,
        summary: parsed.summary,
        source,
        detail: "检查页面结构、脚本语法与启动状态",
      });
      await inspect(source, signal, seed, notes);
      if (attempt > 0) notes.push("首次修改未通过检查，已修复并试运行。");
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
