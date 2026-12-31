import type { Blueprint, Look, StyleChoice } from "../domain/blueprint";

export const lookLabels: Record<StyleChoice, string> = {
  auto: "自动风格",
  clean: "简约清爽",
  soft: "柔和圆润",
  dark: "深色模式",
  paper: "文艺复古",
};
const swatches: [RegExp, string][] = [
  [/薄荷|mint/i, "#119978"],
  [/森林绿|墨绿|深绿|forest green/i, "#19664e"],
  [/青绿|蓝绿|湖蓝|孔雀蓝|teal/i, "#0d858c"],
  [/天蓝|浅蓝|sky blue/i, "#1585c8"],
  [/深蓝|藏蓝|navy/i, "#244587"],
  [/蓝紫|靛蓝|indigo/i, "#5050ce"],
  [/克莱因蓝|电光蓝/i, "#193deb"],
  [/蓝[色调白系]|海洋|blue/i, "#2862e4"],
  [/绿色?|抹茶|green/i, "#22855d"],
  [/紫|鸢尾|lavender|purple|violet/i, "#8251cb"],
  [/粉|玫瑰|pink|rose/i, "#cf4685"],
  [/橙|橘|orange/i, "#dc6017"],
  [/红|red\b/i, "#d2384b"],
  [/黄|金色|yellow/i, "#ad750e"],
  [/咖啡色|棕|brown/i, "#8d5236"],
  [/黑白|黑色|灰色|monochrome/i, "#333843"],
];
export function accentIn(prompt: string) {
  return prompt.match(/#[\da-f]{6}\b/i)?.[0] ?? swatches.find(([regex]) => regex.test(prompt))?.[1];
}
export function inferLook(prompt: string): Look | undefined {
  if (/深色|黑色背景|暗(色|黑)|夜间|夜晚模式|dark|night mode|黑金/i.test(prompt)) return "dark";
  if (/简[约洁]|清爽|浅色|亮色|干净|白底|白色背景|极简|明亮|light mode|minimal/i.test(prompt))
    return "clean";
  if (/柔和|渐变|温柔|可爱|治愈|圆润|圆角|活泼|马卡龙|粉色|cute|soft|playful/i.test(prompt))
    return "soft";
  if (/复古|文艺|杂志|纸张|奶油|serif|vintage|editorial/i.test(prompt)) return "paper";
}
export function stylePlan(plan: Blueprint, prompt: string, choice: StyleChoice) {
  const finalDesign = prompt.match(/^页面风格采用(.+)$/m)?.[1];
  if (finalDesign) {
    plan.look = inferLook(finalDesign) ?? (choice === "auto" ? plan.look : choice);
    plan.accent = accentIn(finalDesign) ?? accentIn(prompt) ?? plan.accent;
    return;
  }
  plan.look = choice === "auto" ? (inferLook(prompt) ?? plan.look) : choice;
  plan.accent = accentIn(prompt) ?? plan.accent;
}

export function extractTitle(prompt: string) {
  const confirmed = prompt.match(/\n以确认后的方案为准\n应用名称为「([^\n]{1,60})」\n/);
  if (confirmed) return confirmed[1].trim();
  const explicit = prompt.match(
    /(?:名(?:字|称)?(?:叫做?|定为|[为是：:])|叫做?|取名(?:为)?|命名(?:为)?|(?:标题|名字|应用名|名称)(?:改成|换成|设为|改为|用|是|为|叫|[：:])|(?:named?|titled?)\s*)\s*[「『《“"'【]?([^」』》”"'】\n，。、：,；;！!]{1,35})/i,
  );
  const quoted = prompt.match(/[「『《“"【]([^」』》”"】\n]{1,28})[」』》”"】]/);
  return (explicit?.[1] ?? quoted?.[1])
    ?.split(
      /(?:的(?:应用|网站|小?工具|网页|小程序|待办|记账|平台|App|个人|项目|任务|习惯|番茄|清单|日记|笔记|电商|作品|摄影|店铺|商城)|并且|支持|需要|同时|可以|并把|功能包括)/i,
    )[0]
    ?.trim();
}
