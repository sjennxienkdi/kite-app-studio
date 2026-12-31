import { ZodError } from "zod";
import type { Blueprint, StyleChoice } from "../domain/blueprint";
import type { ModelRequest } from "../domain/protocol";
import { composeScene, sceneRequest, wantsScene, isSceneGame, isLightingRequest } from "./scene";

export function sceneRoute(prompt: string, existing?: Blueprint): "scene" | "code" | "normal" {
  const current = existing?.sections[0].kind === "scene3d";
  if (!current && existing) return "normal";
  const original = prompt.split("\n\n以确认后的方案为准\n")[0];
  const replace = /改做|改成一个|重做一个|start over/i.test(original);
  const ui =
    /修改源码|修改代码|改.{0,4}按钮|添加页面|手写代码|自定义交互|重写界面|(?:添加|加入|新增|增加|移除|删除).{0,6}(?:页面|按钮|工具栏|面板|导出格式)/.test(
      original,
    );
  if (current && (isSceneGame(original) || /地形图|物理引擎/.test(original))) return "code";
  if (current && (ui || replace) && !isLightingRequest(original)) return "code";
  if (wantsScene(original) || (current && isLightingRequest(original)) || current) return "scene";
  return /(?:\b3D|三维|建模)/i.test(original) ? "code" : "normal";
}

type Composed = NonNullable<ReturnType<typeof composeScene>>;
type Options = {
  model: string;
  prompt: string;
  style: StyleChoice;
  previous?: Blueprint;
  request: (req: ModelRequest) => Promise<string>;
  inspect: (scene: Composed) => Promise<void>;
  signal: AbortSignal;
};

// Bad geometry gets one correction. Transport problems never initiate a
// second request, and a broken model is never replaced by an unrelated demo.
export async function generateScene({
  model,
  prompt,
  style,
  previous,
  request,
  inspect,
  signal,
}: Options) {
  let diagnostic: string | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    signal.throwIfAborted();
    const raw = await request({
      model,
      prompt,
      style,
      task: "scene",
      previous: sceneRequest(previous),
      diagnostic,
    });
    signal.throwIfAborted();
    try {
      const result = composeScene(raw, style, previous);
      if (!result && previous && isLightingRequest(prompt) && !isSceneGame(prompt))
        throw Error(
          "灯效、亮度、调光旋钮需在当前三维场景中增量编辑。使用 pose、edits、add 或 joints，不能用 code。",
        );
      if (!result) return null;
      await inspect(result);
      signal.throwIfAborted();
      return { ...result, repaired: !!attempt };
    } catch (error) {
      signal.throwIfAborted();
      const reason =
        error instanceof ZodError
          ? error.issues
              .slice(0, 4)
              .map((x) => x.path.join(".") + " " + x.message)
              .join("，")
          : error instanceof SyntaxError
            ? "不是完整的 JSON 对象"
            : (error as Error).message;
      diagnostic = reason.slice(0, 650);
      if (attempt) throw Error("三维场景校验未通过，已保留原版本。" + diagnostic);
    }
  }
  return null;
}
