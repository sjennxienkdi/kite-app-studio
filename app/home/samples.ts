import type { Blueprint, Kind } from "../../lib/domain/blueprint";
import { catalog, makeSection } from "../../lib/agent/catalog";

export interface Sample {
  kind: Kind;
  name: string;
  category: "效率工具" | "生活方式" | "展示网站" | "趣味互动";
  prompt: string;
  description: string;
}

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
  {
    kind: "scene3d",
    name: "形构 · 3D 建模工作台",
    category: "效率工具",
    description: "程序化搭建几何体，调整参数并导出 OBJ",
    prompt:
      "做一个参数化 3D 建模工作台，支持添加立方体、球体和圆柱体，拖动旋转场景，修改颜色和位置，保存场景并导出 OBJ。",
  },
];
export const ideas: { icon: string; label: string; text: string }[][] = [
  [
    {
      icon: "tasks",
      label: "待办清单",
      text: "做一个极简待办清单，支持添加、编辑、勾选和删除任务，按优先级和截止日期筛选，显示完成进度。",
    },
    { icon: "wallet", label: "个人记账", text: samples[1].prompt },
    { icon: "focus", label: "番茄时钟", text: samples[2].prompt },
    {
      icon: "gallery",
      label: "个人作品集",
      text: "做一个独立设计师的个人作品集，包含个人简介、可按类别筛选的作品列表、作品详情和联系方式。",
    },
  ],
  [
    { icon: "habit", label: "习惯打卡", text: samples[5].prompt },
    { icon: "kanban", label: "项目看板", text: samples[4].prompt },
    {
      icon: "book",
      label: "阅读书架",
      text: "设计一个个人阅读书架，能添加书名和作者、标记阅读状态、给书评星和写读书笔记。",
    },
    { icon: "memory", label: "记忆翻牌", text: samples[6].prompt },
  ],
  [
    { icon: "shop", label: "烘焙小店", text: samples[3].prompt },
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
    { icon: "brush", label: "自由画板", text: samples[7].prompt },
  ],
];
export function samplePlan(sample: Sample): Blueprint {
  const { kind } = sample;
  const recipe = catalog[kind];
  const section = makeSection(kind);
  if (kind === "ledger") section.options.export = true;
  return {
    schema: 1,
    name: recipe.name,
    look: recipe.look ?? "clean",
    accent: recipe.accent,
    sections: [section],
  };
}
