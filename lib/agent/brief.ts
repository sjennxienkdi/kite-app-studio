import { z } from "zod";
import { approvedBriefSchema } from "../domain/brief";
import { stripFence } from "./code";
import { lookLabels } from "./style";
import type { Blueprint, Section } from "../domain/blueprint";

const short = z.string().trim().min(1);
const briefSchema = z.object({
  title: short.max(45),
  goal: short.max(260),
  features: z.array(short.max(170)).min(1).max(8),
  design: short.max(240),
  questions: z
    .array(
      z.object({
        label: short.max(100),
        choices: z.array(short.max(100)).min(2).max(4),
        multiple: z.boolean().optional(),
      }),
    )
    .max(3)
    .default([]),
});
export type Brief = z.infer<typeof briefSchema>;
export function recommendedAnswers(brief: Brief): string[][] {
  const sensitive =
    /公开|外发|上传|分享|联[网机]|云端|推送|通知|发送|注册|登录|密码|付费|支付|扣款|删除|清空|同步|publish|share|upload|delete|payment|sync|send/i;
  return brief.questions.map((q) =>
    sensitive.test([q.label, ...q.choices].join(" ")) ? [] : [q.choices[0]],
  );
}

export function choiceAnswers(brief: Brief, answers: string[][]) {
  return brief.questions.map((q, i) =>
    q.choices
      .filter((choice) => answers[i]?.includes(choice))
      .slice(0, q.multiple ? 4 : 1)
      .join("、"),
  );
}
export function confirmBrief(
  original: string,
  brief: Brief,
  answers: string[][],
  extra: string,
  engine: string,
) {
  const choices = choiceAnswers(brief, answers);
  return approvedBriefSchema.parse({
    original,
    title: brief.title,
    goal: brief.goal,
    design: brief.design,
    features: [...new Set(brief.features.map((f) => f.trim()).filter(Boolean))],
    decisions: brief.questions.flatMap((q, i) =>
      choices[i] ? [{ question: q.label, answer: choices[i] }] : [],
    ),
    extra,
    engine,
  });
}
export function readBrief(raw: string) {
  const brief = briefSchema.parse(JSON.parse(stripFence(raw)));
  brief.features = [...new Set(brief.features)];
  brief.questions = brief.questions.filter((q) => new Set(q.choices).size === q.choices.length);
  return brief;
}

const pageIdeas: Partial<Record<Section["kind"], string[]>> = {
  focus: ["专注与休息时长可调", "切换白噪音", "记录当天完成的专注次数"],
  shop: ["按分类浏览商品", "增加、减少购物袋内的数量", "模拟下单，保留本机订单记录"],
  gallery: ["浏览全屏摄影作品", "查看作品详情并收藏"],
  calculator: ["支持加减乘除和百分比", "保留计算记录并可清空"],
  memory: ["点击卡片翻面配对", "记录步数和用时", "可重新开始"],
  drawing: ["自由画笔、颜色和粗细调节", "撤销、橡皮擦和清空", "保存为图片"],
  scene3d: [
    "点选构件调整位置、尺寸和材质",
    "拖动查看不同角度，切换线框和自动旋转",
    "保存两个造型方案，刷新后可以切换",
    "按当前姿态导出 OBJ、STL 或可恢复的 JSON",
  ],
  picker: ["添加或移除候选项", "随机抽选并查看历史"],
  habit: ["设定目标并按日期打卡", "查看连续天数和本周完成情况"],
  ledger: ["记录收入和支出", "设置月度预算并查看结余"],
  tasks: ["添加、编辑和完成任务", "显示完成进度"],
  kanban: ["拖动卡片切换任务状态", "记录优先级与截止日期"],
  reading: ["维护书名和作者", "按阅读状态筛选并评分"],
};
export function outlineFromPlan(plan: Blueprint, request = ""): Brief {
  const s = plan.sections[0],
    records = s.view !== "special";
  const tasks =
    pageIdeas[s.kind] ??
    (records
      ? [
          "添加、编辑和删除" + s.item,
          "输入" +
            s.fields
              .slice(0, 5)
              .map((f) => f.label)
              .join("、"),
        ]
      : [s.subtitle]);
  const features = [...tasks];
  const questions: Brief["questions"] = [];
  if (s.scene?.joints.length)
    features.unshift("调节" + s.scene.joints.map((j) => j.name).join("、") + "，检查相关部件是否联动");
  if (s.scene?.objects.some((p) => p.repeat)) features.unshift("修改阵列数量与间距，按组替换同色部件");
  if (s.options.weekly) features.push("查看本周新增与完成的任务，按负责人汇总并导出周报文本");
  if (s.kind === "kanban") {
    if (s.options.filter) features.push("按负责人和状态筛选任务，查看各状态的任务数");
    if (!s.options.weekly && !/周报|本周汇总/.test(request))
      questions.push({ label: "进度怎么复盘？", choices: ["生成本周周报", "只看当前任务进度"] });
    if (!s.fields.some((f) => f.label === "标签") && !/标签/.test(request))
      questions.push({ label: "如何组织任务？", choices: ["按负责人和优先级管理", "再添加标签字段"] });
    if (!/导出|CSV/i.test(request) && !s.options.export)
      questions.push({
        label: "需要将任务明细交给同事吗？",
        choices: ["开启 CSV 导出", "关闭 CSV 导出"],
      });
  } else if (records && s.kind !== "habit") {
    if (!/表格|列表|卡片|看板/.test(request) && s.view !== "board") {
      const views = ["列表布局", "卡片布局", "表格布局"];
      const picked = s.view === "cards" ? 1 : s.view === "table" ? 2 : 0;
      questions.push({
        label: "记录用哪种方式展示？",
        choices: [views[picked], ...views.filter((_, i) => i !== picked)],
      });
    }
    if (!s.options.export && !/导出|csv/i.test(request))
      questions.push({ label: "需要导出功能吗？", choices: ["开启 CSV 导出", "关闭 CSV 导出"] });
  }
  if (records && s.options.search) features.push("按关键词搜索" + s.item);
  if (records && s.options.export) features.push("导出 CSV");
  if (plan.sections.length > 1)
    features.push(
      "增加页面 " +
        plan.sections
          .slice(1)
          .map((p) => p.title)
          .join("、"),
    );
  return {
    title: plan.name,
    goal: s.subtitle || "创建可操作的" + plan.name,
    features: [...new Set(features.filter(Boolean))],
    design: lookLabels[plan.look] + "，主题色 " + plan.accent,
    questions,
  };
}
export function buildBriefPrompt(
  request: string,
  brief: Brief,
  answers: (string | undefined)[],
  additional: string,
) {
  const core = request.trim();
  const lines = [
    core,
    "\n以确认后的方案为准",
    "应用名称为「" + brief.title.trim() + "」",
    brief.goal.trim(),
    ...brief.features.filter((action) => action.trim()).map((action, i) => i + 1 + ". " + action.trim()),
    "页面风格采用" + brief.design.trim().replace(/\s*\n\s*/g, " "),
    ...answers.filter(Boolean),
    additional.trim(),
  ];
  return lines.filter(Boolean).join("\n");
}
