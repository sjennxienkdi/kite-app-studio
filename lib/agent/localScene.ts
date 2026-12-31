import type { Part, Scene } from "../domain/scene";
import { accentIn } from "./style";
import { mergePose, scenePreset } from "./scene";
import type { Section } from "../domain/blueprint";

const shapes: [RegExp, Part["type"], string][] = [
  [/长方体|立方体|方块/, "cube", "立方体"],
  [/球体|圆球|球形/, "sphere", "球体"],
  [/圆柱/, "cylinder", "圆柱体"],
  [/圆锥/, "cone", "圆锥体"],
  [/圆台/, "frustum", "圆台"],
  [/圆环|金属环/, "torus", "圆环"],
  [/三棱柱/, "prism", "三棱柱"],
  [/键帽/, "keycap", "键帽"],
];
const alias: [RegExp, string][] = [
  [/空格(?:键)?/, "space"],
  [/回车/, "enter"],
  [/退格/, "backspace"],
  [/退出键|esc键/i, "escape"],
  [/灯带/, "strip"],
  [/外壳/, "tray"],
  [/灯罩(?:的)?(?:包边|边缘)/, "rim"],
  [/灯罩/, "shade"],
  [/底座/, "base"],
  [/灯泡/, "bulb"],
  [/舷窗(?:的)?边框/, "rim"],
  [/舷窗/, "port"],
  [/整流罩|尖顶/, "nose"],
  [/喷口/, "nozzle"],
];
function identify(scene: Scene, fragment: string) {
  const exact = scene.objects.filter((p) => fragment.includes(p.name));
  if (exact.length) return exact;
  for (const [test, id] of alias) {
    const p = scene.objects.find((p) => p.id === id);
    if (p && test.test(fragment)) return [p];
  }
  if (/键帽/.test(fragment)) return scene.objects.filter((p) => p.type === "keycap");
  if (/灯臂|尾翼/.test(fragment))
    return scene.objects.filter((p) => p.name.includes(fragment.includes("灯臂") ? "灯臂" : "尾翼"));
  const shape = shapes.find(([re]) => re.test(fragment))?.[1];
  if (shape) return scene.objects.filter((p) => p.type === shape);
  return [];
}
function tint(text: string) {
  const hex = text.match(/#[0-9A-Fa-f]{6}\b/)?.[0];
  return (
    hex ??
    (/白色|象牙白/.test(text)
      ? "#f8f5ec"
      : /黑色/.test(text)
        ? "#1b2435"
        : /金色/.test(text)
          ? "#ebb66b"
          : accentIn(text))
  );
}
// Local edits only affect named parts. General geometry construction goes
// through the model tool. Do not interpret a color in a part as UI styling.
export function editOfflineScene(section: Section, request: string, initial: boolean) {
  if (!section.scene) scenePreset(section, "");
  const scene = section.scene!;
  const changes: string[] = [];
  const controls: string[] = [];
  for (const line of request.split(/[，。；;,\n]/)) {
    if (!line.trim()) continue;
    if (/(?:不要|无需|不需要|不改|保留|不变|不动)/.test(line)) continue;
    const brightness = /亮度\D{0,6}(\d{1,3})\s*%?/.exec(line);
    const effect = /常亮|关闭(?:游戏模式|灯效)/.test(line)
      ? "steady"
      : /呼吸灯|呼吸模式/.test(line)
        ? "pulse"
        : /游戏模式|彩虹|流光|RGB/i.test(line)
          ? "spectrum"
          : undefined;
    if (brightness || effect) {
      if (effect && !scene.objects.some((p) => p.finish === "light"))
        throw Error("请先将一个部件设为发光材质，再开启灯效。");
      if (brightness && (+brightness[1] < 25 || +brightness[1] > 160))
        throw Error("灯光亮度范围为 25% 至 160%。");
      scene.pose = mergePose(scene, {
        light: true,
        ...(effect ? { effect } : {}),
        ...(brightness ? { brightness: +brightness[1] } : {}),
      });
      if (effect)
        changes.push("切换为" + { pulse: "呼吸", spectrum: "流光", steady: "常亮" }[effect] + "灯效");
      if (brightness) changes.push("调整亮度至 " + brightness[1] + "%");
    }
    const finish: Part["finish"] | undefined = /金属/.test(line)
      ? "metal"
      : /哑光/.test(line)
        ? "matte"
        : /发光/.test(line)
          ? "light"
          : undefined;
    const color = tint(line);
    const add =
      !initial &&
      !/支持|按钮|功能|页面|导入|字段/.test(line) &&
      /(?:添加|新增|加一个|加上|增加|放一个)/.test(line);
    const shape = add && shapes.find(([test]) => test.test(line));
    if (shape) {
      if (
        scene.objects.length >= 48 ||
        scene.objects.reduce((total, p) => total + (p.repeat?.count ?? 1), 0) >= 192
      )
        throw Error("已达到部件上限，请先删掉一些部件。");
      const [, type, name] = shape;
      let n = 1;
      while (scene.objects.some((p) => p.id === "extra" + n)) n++;
      const p: Part = {
        id: "extra" + n,
        type,
        name: "新" + name + " " + n,
        color: color ?? "#3d87c2",
        finish: finish ?? "matte",
        position: [0, 0.45, 1.6 + (n - 1) * 0.84],
        size: [0.8, type === "torus" ? 0.16 : 0.8, 0.8],
        rotation: [0, 0, 0],
      };
      scene.objects.push(p);
      changes.push("添加" + name);
      continue;
    }
    if ((color || finish) && !/(?:主题色|背景|界面|整体风格|页面风格|模式)/.test(line)) {
      const parts = identify(scene, line);
      if (parts.length) {
        let different = false;
        for (const p of parts) {
          if (color && p.color.toLowerCase() !== color.toLowerCase()) {
            p.color = color;
            different = true;
          }
          if (finish && p.finish !== finish) {
            p.finish = finish;
            different = true;
          }
        }
        if (different)
          changes.push(
            parts.length > 1
              ? "更新 " + parts.length + " 个部件的外观"
              : "更新" + parts[0].name + "的外观",
          );
        continue;
      }
      if (
        !initial &&
        /(?:改成|设为|改为|换成|换为|涂成|改到|材质)/.test(line) &&
        !/(?:整体|用.{0,5}色系|主色|配色)/.test(line)
      )
        throw Error("找不到要修改的部件。请用面板中显示的部件名，或切换智能模式。");
    }
    controls.push(line);
  }
  return { changes, controls: controls.join("，") };
}
