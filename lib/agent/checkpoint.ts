import { blueprintSchema, type Blueprint, type StorageState } from "../domain/blueprint";
import { sceneSchema } from "../domain/scene";

// This is an explicit promotion from local working state to versioned source.
// Never copy bookmarks, provenance, unrelated localStorage keys or arbitrary JSON.
export function captureDesign(original: Blueprint, storage: StorageState) {
  const section = original.sections[0];
  if (section.kind !== "scene3d") throw Error("当前版本不是参数化模型。");
  const value = storage["kite:scene3d:" + section.id];
  if (!value) throw Error("模型尚未保存。请等待预览加载后重试。");
  let parsed;
  try {
    const raw = JSON.parse(value);
    if (Array.isArray(raw?.objects) && !raw.objects.length) throw new RangeError();
    const { objects, joints, camera, angles, brightness, effect, wire, light, grid, auto } = raw;
    parsed = sceneSchema.safeParse({
      objects,
      joints,
      pose: { camera, angles, brightness, effect, wire, light, grid, auto },
    });
  } catch (e) {
    if (e instanceof RangeError) throw Error("当前场景没有部件，请先添加一个几何体。");
    throw Error("无法读取当前模型，请检查预览或载入有效的场景文件。");
  }
  if (!parsed.success) throw Error("模型参数或关节有误，未写入版本。请先检查预览。");
  const plan = structuredClone(original);
  plan.sections[0].rows = [];
  plan.sections[0].scene = parsed.data;
  return blueprintSchema.parse(plan);
}
