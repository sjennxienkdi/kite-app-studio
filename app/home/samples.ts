import type { Blueprint, Kind } from "../../lib/domain/blueprint";
import { scenePreset } from "../../lib/agent/scene";
import { catalog, makeSection } from "../../lib/agent/catalog";

export interface Sample {
  kind: Kind;
  name: string;
  category: "效率工具" | "生活方式" | "展示网站" | "趣味互动";
  prompt: string;
  description: string;
}

export const sceneSamples = [
  {
    key: "keyboard",
    label: "机械键盘",
    name: "栖键 · 3D 机械键盘",
    description: "定制 61 键配色、旋钮调光，导出带材质的 GLB",
    prompt:
      "做一个可交互的 3D 机械键盘定制器，61 个键帽按组排列，显示键帽字，能调倾角、旋钮亮度、灯效和配色，保存两套方案，导出 GLB、OBJ、STL 和 JSON。",
  },
  {
    key: "lamp",
    label: "关节桌灯",
    name: "拾光 · 关节桌灯",
    description: "调节灯臂、灯罩俯仰与配色",
    prompt:
      "做一个可以调整灯臂和灯罩俯仰的 3D 关节桌灯，搭配颜色和材质，开关灯光，支持保存两套方案和导出模型。",
  },
  {
    key: "rocket",
    label: "星际火箭",
    name: "星港 · 火箭模型",
    description: "点选舷窗、尾翼和整流罩，尝试不同材质",
    prompt: "搭一个有舷窗、尾翼和喷口的三维火箭模型，支持旋转和线框模式，可以编辑部件造型。",
  },
  {
    key: "basic",
    label: "自由搭建",
    name: "形构 · 3D 建模工作台",
    description: "添加几何体、设置直线阵列、导出三维网格",
    prompt:
      "做一个参数化 3D 建模工作台，支持立方体、球体和圆柱体，拖动旋转场景，修改颜色和位置，保存场景并导出 OBJ。",
  },
].map((item) => ({ ...item, kind: "scene3d" as const, category: "效率工具" as const }));
export const samples: Sample[] = [
  {
    kind: "gallery",
    name: "Wander · 旅行摄影集",
    category: "展示网站",
    description: "沉浸式画廊，可切换风景与收藏照片",
    prompt: "做一个叫 Wander 的旅行摄影作品集，用全屏风景照片做首页，支持浏览、切换和收藏作品。",
  },
  {
    kind: "ledger",
    name: "轻记账 · 收支看板",
    category: "生活方式",
    description: "收支明细、预算与分类统计",
    prompt:
      "做一个简洁的紫色个人记账应用，显示余额、收入、支出和统计图，支持月度预算、按分类筛选和导出 CSV。",
  },
  sceneSamples[0],
  {
    kind: "focus",
    name: "暮色 · 番茄时钟",
    category: "效率工具",
    description: "沉浸专注、白噪音和自定义时长",
    prompt:
      "做一个以暮色湖泊为背景的番茄时钟，支持 25 分钟专注和 5 分钟休息、切换白噪音，统计今日专注次数。",
  },
  {
    kind: "shop",
    name: "Bready · 烘焙小店",
    category: "展示网站",
    description: "烘焙菜单、购物袋与模拟下单",
    prompt: "做一个叫 Bready 的奶油色面包店点单网站，有商品分类、购物车、数量调整和模拟下单。",
  },
  {
    kind: "kanban",
    name: "项目协作看板",
    category: "效率工具",
    description: "拖动卡片，跟进优先级与负责人",
    prompt: "做一个三列任务看板，任务卡片可拖动，显示负责人、优先级和截止日期。",
  },
  {
    kind: "habit",
    name: "小满 · 习惯打卡",
    category: "生活方式",
    description: "周视图、连续天数与每日目标",
    prompt: "做一个薄荷绿色的习惯打卡应用，支持周视图、每日打卡、计算连续天数和打卡统计。",
  },
  {
    kind: "memory",
    name: "记忆花园",
    category: "趣味互动",
    description: "翻牌配对，记录最少步数",
    prompt: "做一个可以玩的植物主题记忆翻牌配对游戏，显示步数、用时和最好成绩。",
  },
  {
    kind: "drawing",
    name: "小小涂鸦板",
    category: "趣味互动",
    description: "画笔、橡皮擦、撤销和保存图片",
    prompt: "做一个简约的画板，能调整线条颜色和粗细、撤销、多次绘制、用橡皮擦清除和导出图片。",
  },
];
const example = (kind: Kind) => samples.find((sample) => sample.kind === kind)!.prompt;
export function sampleFromHash(hash: string) {
  const route = hash.match(/^#\/sample\/([a-z0-9]+)(?:\/([a-z]+))?$/);
  if (!route) return null;
  if (route[1] === "scene3d")
    return sceneSamples.find((item) => item.key === (route[2] ?? "keyboard")) ?? null;
  return route[2] ? null : (samples.find((s) => s.kind === route[1]) ?? null);
}
export const ideas: { icon: string; label: string; text: string }[][] = [
  [
    {
      icon: "tasks",
      label: "待办清单",
      text: "做一个极简待办清单，支持添加、编辑、勾选和删除任务，按优先级和截止日期筛选，显示完成进度。",
    },
    { icon: "wallet", label: "个人记账", text: example("ledger") },
    { icon: "focus", label: "番茄时钟", text: example("focus") },
    { icon: "cube", label: "3D 建模", text: example("scene3d") },
  ],
  [
    { icon: "habit", label: "习惯打卡", text: example("habit") },
    { icon: "kanban", label: "项目看板", text: example("kanban") },
    {
      icon: "book",
      label: "阅读书架",
      text: "设计一个个人阅读书架，能添加书名和作者、标记阅读状态、给书评星和写读书笔记。",
    },
    { icon: "memory", label: "记忆翻牌", text: example("memory") },
  ],
  [
    { icon: "shop", label: "烘焙小店", text: example("shop") },
    {
      icon: "note",
      label: "心情日记",
      text: "做一个日记本，能按日期和心情记录每天的生活，支持搜索和收藏。",
    },
    {
      icon: "clock",
      label: "幸运转盘",
      text: "做一个解决今天吃什么的随机转盘，可以自己添加、删除选项，还要保留抽选历史。",
    },
    { icon: "brush", label: "自由画板", text: example("drawing") },
  ],
  [
    {
      icon: "gallery",
      label: "个人作品集",
      text: "做一个独立设计师的个人作品集，包含个人简介、可按类别筛选的作品列表、作品详情和联系方式。",
    },
    { icon: "cube", label: "关节桌灯", text: sceneSamples[1].prompt },
    { icon: "cube", label: "火箭模型", text: sceneSamples[2].prompt },
    {
      icon: "tasks",
      label: "团队周报",
      text: "做一个团队周报与任务看板，能设置负责人和优先级、切换状态，自动汇总本周任务。",
    },
  ],
];
export function samplePlan(sample: Sample): Blueprint {
  const { kind } = sample;
  const recipe = catalog[kind];
  const section = makeSection(kind);
  if (kind === "scene3d") scenePreset(section, sample.prompt);
  if (kind === "ledger") section.options.export = true;
  return {
    schema: 1,
    name: kind === "scene3d" ? section.title : recipe.name,
    look: recipe.look ?? "clean",
    accent: recipe.accent,
    sections: [section],
  };
}
