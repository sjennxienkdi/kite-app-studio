import { z } from "zod";
import {
  type Part,
  type Vec3,
  type Scene,
  sceneSchema,
  jointSchema,
  partSchema,
  poseSchema,
} from "../domain/scene";
import { blueprintSchema, type Blueprint, type Section, type StyleChoice } from "../domain/blueprint";
import { catalog, makeSection } from "./catalog";

function part(
  id: string,
  name: string,
  type: Part["type"],
  color: string,
  position: Vec3,
  size: Vec3,
  rotation: Vec3 = [0, 0, 0],
  finish: Part["finish"] = "matte",
  ratio?: number,
): Part {
  return { id, name, type, color, position, size, rotation, finish, ...(ratio ? { ratio } : {}) };
}
export function lamp(): Scene {
  const blue = "#204e57",
    amber = "#ef823c",
    brass = "#eab675",
    dark = "#243440",
    cream = "#ffe9af";
  const armAngle = 25,
    angle = (armAngle * Math.PI) / 180;
  const armLength = 3.5;
  const x = -0.8 + Math.sin(angle) * armLength,
    y = 0.53 + Math.cos(angle) * armLength;
  const head = 24,
    sin = Math.sin((head * Math.PI) / 180),
    cos = Math.cos((head * Math.PI) / 180);
  const tip = (distance: number): Vec3 => [x + sin * distance, y - cos * distance, 0];
  return {
    objects: [
      part(
        "shade",
        "琥珀灯罩",
        "frustum",
        amber,
        tip(0.81),
        [1.87, 1.12, 1.87],
        [0, 0, head],
        "matte",
        0.29,
      ),
      part("rim", "灯罩包边", "torus", brass, tip(1.37), [1.92, 0.076, 1.92], [0, 0, head], "metal"),
      part("bulb", "暖光灯泡", "sphere", cream, tip(1.37), [0.7, 0.66, 0.7], [0, 0, head], "light"),
      part("cap", "灯罩顶盖", "cylinder", blue, tip(0.14), [0.5, 0.26, 0.5], [0, 0, head]),
      part("hinge", "上转轴", "cylinder", blue, [x, y, 0], [0.48, 0.65, 0.48], [90, 0, 0], "metal"),
      part("knob", "上轴旋钮", "cylinder", brass, [x, y, 0.34], [0.27, 0.1, 0.27], [90, 0, 0], "metal"),
      part(
        "arm",
        "左侧灯臂",
        "cube",
        blue,
        [(x - 0.8) / 2, (y + 0.53) / 2, 0.175],
        [0.18, armLength, 0.11],
        [0, 0, -armAngle],
      ),
      part(
        "armb",
        "右侧灯臂",
        "cube",
        blue,
        [(x - 0.8) / 2, (y + 0.53) / 2, -0.175],
        [0.18, armLength, 0.11],
        [0, 0, -armAngle],
      ),
      part(
        "link",
        "黄铜拉杆",
        "cylinder",
        brass,
        [(x - 0.8) / 2, (y + 0.53) / 2, 0],
        [0.088, armLength, 0.088],
        [0, 0, -armAngle],
        "metal",
      ),
      part("pivot", "底部转轴", "cylinder", blue, [-0.8, 0.53, 0], [0.6, 0.69, 0.6], [90, 0, 0]),
      part(
        "dial",
        "底轴旋钮",
        "cylinder",
        brass,
        [-0.8, 0.53, 0.36],
        [0.3, 0.1, 0.3],
        [90, 0, 0],
        "metal",
      ),
      part("stand", "旋转托座", "cube", blue, [-0.8, 0.36, 0], [0.59, 0.3, 0.46]),
      part(
        "base",
        "青瓷底座",
        "frustum",
        blue,
        [-0.42, 0.185, 0],
        [2.46, 0.25, 2.46],
        [0, 0, 0],
        "matte",
        0.89,
      ),
      part("rubber", "防滑底垫", "cylinder", dark, [-0.42, 0.044, 0], [2.3, 0.085, 2.3]),
      part("switch", "开关", "cylinder", amber, [0.17, 0.345, 0.34], [0.23, 0.12, 0.23]),
    ],
    joints: [
      {
        name: "灯罩俯仰",
        axis: "z",
        pivot: [x, y, 0],
        min: -38,
        max: 56,
        parts: ["shade", "rim", "bulb", "cap"],
      },
      {
        name: "灯臂角度",
        axis: "z",
        pivot: [-0.8, 0.53, 0],
        min: -28,
        max: 40,
        parts: ["shade", "rim", "bulb", "cap", "hinge", "knob", "arm", "armb", "link"],
      },
    ],
  };
}
export function rocket(): Scene {
  const sky = "#428cf7",
    white = "#e7f0ff",
    red = "#e64d3b",
    navy = "#213758";
  return {
    objects: [
      part("nose", "火箭整流罩", "cone", red, [0, 4.45, 0], [1.75, 1.5, 1.75]),
      part("body", "主舱", "cylinder", white, [0, 2.5, 0], [1.75, 2.4, 1.75]),
      part("rim", "舷窗边框", "cylinder", navy, [0, 2.84, 0.84], [0.81, 0.19, 0.81], [90, 0, 0], "metal"),
      part("port", "舷窗玻璃", "sphere", sky, [0, 2.84, 0.95], [0.62, 0.62, 0.19], [0, 0, 0], "metal"),
      part("belt", "识别环", "cylinder", sky, [0, 1.66, 0], [1.78, 0.19, 1.78]),
      part(
        "engine",
        "推进器",
        "frustum",
        navy,
        [0, 1.06, 0],
        [1.12, 0.49, 1.12],
        [180, 0, 0],
        "metal",
        0.98,
      ),
      part(
        "nozzle",
        "尾喷口",
        "frustum",
        red,
        [0, 0.66, 0],
        [1.38, 0.37, 1.38],
        [0, 0, 0],
        "metal",
        0.58,
      ),
      ...[0, 1, 2, 3].map((i) =>
        part(
          "fin" + i,
          "尾翼 " + (i + 1),
          "cube",
          red,
          [1.02 * Math.cos((i * Math.PI) / 2), 0.96, -1.02 * Math.sin((i * Math.PI) / 2)],
          [0.4, 1.89, 0.32],
          [0, i * 90, 0],
        ),
      ),
    ],
    joints: [],
  };
}
export function simpleScene(): Scene {
  return {
    objects: [
      part("block", "主立方体", "cube", "#4281ed", [-1.38, 0.82, 0], [1.6, 1.64, 1.6], [0, 18, 0]),
      part("ball", "展示球体", "sphere", "#fb9257", [0.85, 1.23, 0], [1.6, 1.6, 1.6]),
      part("base", "圆柱台座", "cylinder", "#4eb8a3", [0.85, 0.215, 0], [2, 0.43, 2]),
    ],
    joints: [],
  };
}
export function scenePreset(section: Section, request: string) {
  section.rows = [];
  if (/键盘|键帽|keyboard/i.test(request)) {
    section.title = "栖键 · 机械键盘";
    section.subtitle = "点选键帽换色，上下拖动右侧旋钮调光。";
    section.scene = keyboard();
  } else if (/台灯|桌灯|阅读灯|desk lamp|弧光/i.test(request)) {
    section.title = "拾光 · 关节桌灯";
    section.subtitle = "转动关节，搭配灯罩与底座，把方案保存下来。";
    section.scene = lamp();
  } else if (/火箭|rocket/i.test(request)) {
    section.title = "星港 · 火箭模型";
    section.subtitle = "选择部件，调整造型，导出你的航天器。";
    section.scene = rocket();
  } else section.scene = simpleScene();
}
export const isLightingRequest = (s: string) =>
  /游戏模式|游戏灯|RGB|调光|灯效|呼吸灯|(?:旋钮|灯带).{0,10}亮度|gaming mode/i.test(s);
export function isSceneGame(text: string) {
  const intent = text.replace(
    /游戏(?:模式|灯效|灯光|灯带|键盘|鼠标|手柄|主机|机箱)|(?:game|gaming)\s*(?:mode|lights?|keyboard|controller|mouse)/gi,
    "",
  );
  return /游戏|跑酷|射击|飞行模拟|赛车|\bgame\b/i.test(intent);
}
export function wantsScene(text: string) {
  const request = text.split("\n\n以确认后的方案为准\n")[0];
  return (
    /(?:\b3d|三维|立体模型|(?:机械键盘|桌灯|台灯).{0,24}(?:模型|关节|俯仰|倾角|定制器|定制|键帽|灯效|旋钮)|(?:OBJ|STL).{0,10}模型|参数化建模|立体场景|模型查看器|产品旋转|立体展示|[建搭]模.{0,5}(?:OBJ|STL)|(?:台灯|桌灯|火箭|键盘|望远镜).{0,10}建模)/i.test(
      request,
    ) &&
    !isSceneGame(request) &&
    !/(?:粒子特效|地形图|分子结构|数据可视化|柱状图|3d\s*打印报价|物理引擎|不(?:要|需要)\s*(?:3D|三维))/i.test(
      request,
    )
  );
}
const changes = partSchema
  .partial()
  .extend({
    id: partSchema.shape.id,
    rotation: partSchema.shape.rotation.removeDefault().optional(),
    finish: partSchema.shape.finish.removeDefault().optional(),
    repeat: partSchema.shape.repeat.nullable(),
  })
  .strict();
const responseSchema = z
  .object({
    title: z.string().trim().min(1).max(60).optional(),
    description: z.string().trim().min(1).max(160).optional(),
    objects: z.array(partSchema).min(1).max(48).optional(),
    edits: z.array(changes).max(48).optional(),
    add: z.array(partSchema).max(48).optional(),
    remove: z.array(partSchema.shape.id).max(48).optional(),
    joints: z.array(jointSchema).max(5).optional(),
    pose: poseSchema.partial().optional(),
    accent: z
      .string()
      .regex(/^#[a-f0-9]{6}$/i)
      .optional(),
    look: z.enum(["clean", "dark", "soft", "paper"]).optional(),
  })
  .strict();
export function sceneRequest(plan?: Blueprint) {
  if (!plan) return undefined;
  const s = plan.sections[0];
  return JSON.stringify({
    title: s.title,
    description: s.subtitle,
    accent: plan.accent,
    look: plan.look,
    ...sceneSchema.parse(s.scene ?? simpleScene()),
  });
}
export function composeScene(raw: string, style: StyleChoice, previous?: Blueprint) {
  const text = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  const parsed: unknown = JSON.parse(text);
  if (parsed && typeof parsed === "object" && "tool" in parsed && parsed.tool === "code") return null;
  const data = responseSchema.parse(parsed);
  const old = previous?.sections[0];
  if (previous && old?.kind !== "scene3d") throw Error("当前应用不是参数化模型。");
  if (previous && data.objects) throw Error("续改需要使用 edits、add 或 remove，不能覆盖现有模型。");
  const base = old?.scene ?? simpleScene();
  if (!previous && !data.objects) throw Error("初次生成必须包含 objects");
  if (data.objects && (data.edits || data.add || data.remove))
    throw Error("objects 完整场景和局部操作不能同时出现");
  const lookup = (id: string) => base.objects.some((o) => o.id === id);
  const edits = data.edits ?? [],
    del = new Set(data.remove ?? []);
  if (
    edits.some((o) => !lookup(o.id) || del.has(o.id)) ||
    [...del].some((id) => !lookup(id)) ||
    new Set(edits.map((o) => o.id)).size !== edits.length
  )
    throw Error("局部修改需要引用不重复的已有对象 ID，不能同时删除");
  if (data.add?.some((p) => lookup(p.id))) throw Error("新增构件需要一个全新 ID。");
  const objects = data.objects ?? [
    ...base.objects
      .filter((o) => !del.has(o.id))
      .map((o) => {
        const updated = { ...o, ...edits.find((m) => m.id === o.id) };
        if (updated.repeat === null) delete updated.repeat;
        if (updated.type !== "keycap") delete updated.legends;
        if (updated.legends && !edits.some((e) => e.id === o.id && e.legends))
          updated.legends = updated.legends.slice(0, updated.repeat?.count ?? 1);
        return partSchema.parse(updated);
      }),
    ...(data.add ?? []),
  ];
  const joints =
    data.joints ??
    (data.objects
      ? []
      : base.joints
          .map((j) => ({ ...j, parts: j.parts.filter((id) => !del.has(id)) }))
          .filter((j) => j.parts.length));
  if (previous && objects.length > Math.max(48, base.objects.length))
    throw Error("模型新增部件时，场景不能超过 48 组。");
  const pose =
    base.pose || data.pose ? mergePose({ objects, joints, pose: base.pose }, data.pose) : undefined;
  const scene = sceneSchema.parse({ objects, joints, ...(pose ? { pose } : {}) });
  const name = data.title ?? old?.title ?? "三维造型工坊";
  const plan = blueprintSchema.parse({
    ...(previous ?? { schema: 1 }),
    name,
    accent: data.accent ?? previous?.accent ?? catalog.scene3d.accent,
    look: style !== "auto" ? style : (data.look ?? previous?.look ?? "clean"),
    sections: [
      {
        ...(old ?? makeSection("scene3d")),
        scene,
        rows: [],
        title: name,
        subtitle: data.description ?? old?.subtitle ?? "选择部件修改参数，拖动旋转，滚轮缩放。",
      },
      ...(previous?.sections.slice(1) ?? []),
    ],
  });
  if (previous && sceneRequest(previous) === sceneRequest(plan))
    throw Error("没有输出实际修改，请给出明确的局部更新。");
  const changed = edits.length + (data.add?.length ?? 0) + del.size;
  return {
    plan,
    changed,
    summary:
      (previous && changed ? "已更新 " + changed + " 个部件。" : "已搭建「" + name + "」。") +
      "场景包含 " +
      scene.objects.length +
      " 个部件" +
      (scene.joints.length ? "和 " + scene.joints.length + " 个可调关节" : "") +
      "。点选部件改参数，拖动可环视。导出 GLB 可保留材质，JSON 可继续编辑。",
  };
}

export function mergePose(scene: Scene, update: Partial<NonNullable<Scene["pose"]>> = {}) {
  const prev = scene.pose;
  const isBoard = scene.objects.some((p) => p.type === "keycap");
  return poseSchema.parse({
    camera: isBoard ? { yaw: 13, pitch: 51, zoom: 1 } : { yaw: 24, pitch: 16, zoom: 1 },
    light: true,
    brightness: 100,
    grid: true,
    wire: false,
    auto: false,
    ...prev,
    ...update,
    angles: {
      ...Object.fromEntries(
        scene.joints.map((j) => [j.name, Math.max(j.min, Math.min(j.max, prev?.angles[j.name] ?? 0))]),
      ),
      ...update.angles,
    },
  });
}

// A compact 60% board. Key groups stay editable as rows instead of 60
// unrelated parts. Both tilted and neutral poses use the front feet as pivot.
export function keyboard(): Scene {
  const navy = "#2b3a55",
    pearl = "#faf0d9",
    slate = "#7588ac",
    orange = "#f78140",
    mint = "#49c6b0";
  const objects: Part[] = [
    part("tray", "铝合金外壳", "cube", navy, [0.73, 0.34, 0], [17.06, 0.55, 5.6], [0, 0, 0], "metal"),
    part("plate", "定位板", "cube", "#141e32", [0, 0.644, 0], [15.14, 0.09, 5.18]),
    part(
      "strip",
      "前缘灯带",
      "cube",
      "#fbd79e",
      [0.73, 0.415, 2.813],
      [16.4, 0.075, 0.042],
      [0, 0, 0],
      "light",
    ),
  ];
  objects.push(
    part(
      "dialring",
      "旋钮光圈",
      "cylinder",
      mint,
      [8.39, 0.645, -1.76],
      [1.32, 0.1, 1.32],
      [0, 0, 0],
      "light",
    ),
    part(
      "dial",
      "调光旋钮",
      "cylinder",
      slate,
      [8.39, 0.91, -1.76],
      [1.15, 0.49, 1.15],
      [0, 0, 0],
      "metal",
    ),
    part("marker", "亮度指针", "cube", pearl, [8.39, 1.17, -2.095], [0.078, 0.035, 0.35]),
    part("rail", "侧边灯槽", "cube", "#141e32", [8.39, 0.634, 0.82], [0.46, 0.06, 3.2]),
    {
      ...part(
        "ticks",
        "右侧灯阵",
        "cube",
        mint,
        [8.39, 0.684, -0.58],
        [0.28, 0.045, 0.115],
        [0, 0, 0],
        "light",
      ),
      repeat: { count: 11, step: [0, 0, 0.28] },
    },
  );
  const legends: Record<string, string[]> = {
    escape: ["Esc"],
    digits: [..."1234567890-="],
    backspace: ["Back"],
    tab: ["Tab"],
    alpha1: [..."QWERTYUIOP[]"],
    slash: ["\\"],
    caps: ["Caps"],
    alpha2: [..."ASDFGHJKL;'"],
    enter: ["Enter"],
    shiftL: ["Shift"],
    alpha3: [..."ZXCVBNM,./"],
    shiftR: ["Shift"],
    modL: ["Ctrl", "Fn", "Alt"],
    modR: ["Alt", "Fn", "Menu", "Ctrl"],
  };
  const row = (
    id: string,
    name: string,
    y: number,
    start: number,
    width: number,
    color: string,
    count = 1,
  ) => {
    const key = part(
      id,
      name,
      "keycap",
      color,
      [-7.5 + start + width / 2, 0.94, y - 2],
      [width - 0.08, 0.5, 0.92],
      [0, 0, 0],
      "matte",
      0.77,
    );
    if (count > 1) key.repeat = { count, step: [width, 0, 0] };
    if (legends[id]) key.legends = legends[id];
    objects.push(key);
  };
  row("escape", "退出键", 0, 0, 1, orange);
  row("digits", "数字键", 0, 1, 1, pearl, 12);
  row("backspace", "退格键", 0, 13, 2, slate);
  row("tab", "制表键", 1, 0, 1.5, slate);
  row("alpha1", "上排字母", 1, 1.5, 1, pearl, 12);
  row("slash", "反斜杠", 1, 13.5, 1.5, slate);
  row("caps", "大写锁定", 2, 0, 1.75, slate);
  row("alpha2", "中排字母", 2, 1.75, 1, pearl, 11);
  row("enter", "回车键", 2, 12.75, 2.25, orange);
  row("shiftL", "左 Shift", 3, 0, 2.25, slate);
  row("alpha3", "下排字母", 3, 2.25, 1, pearl, 10);
  row("shiftR", "右 Shift", 3, 12.25, 2.75, slate);
  row("modL", "左功能键", 4, 0, 1.25, slate, 3);
  row("space", "空格键", 4, 3.75, 6.25, mint);
  row("modR", "右功能键", 4, 10, 1.25, slate, 4);
  return {
    objects,
    joints: [
      {
        name: "旋钮调光",
        axis: "y",
        driver: "brightness",
        pivot: [8.39, 0.91, -1.76],
        min: -138,
        max: 138,
        parts: ["dial", "marker"],
      },
      {
        name: "键盘倾角",
        axis: "x",
        pivot: [0, 0.06, 2.8],
        min: 0,
        max: 24,
        parts: objects.map((o) => o.id),
      },
    ],
  };
}
