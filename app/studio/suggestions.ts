// Use only visible product vocabulary and offer small, actionable changes.
// No application records or source text are echoed into the composer.
export function codeSuggestions(html: string, request: string) {
  const ui = html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<[^>]{1,600}>/g, " ")
    .slice(0, 45000);
  const topic = request.slice(0, 500) + " " + ui;
  const choices: string[] = [];
  function offer(existing: RegExp, change: string) {
    if (!existing.test(ui) && !request.includes(change)) choices.push(change);
  }
  if (/任务|周报|看板|待办|工单/.test(topic)) {
    offer(/周报|本周汇总/, "增加本周周报");
    offer(/标签.{0,4}(?:筛选|搜索)|按标签/, "按标签筛选任务");
    offer(/归档/, "归档已完成任务");
    offer(/截止|逾期/, "突出逾期任务");
  } else if (/比分|计分|球赛|对阵/.test(topic)) {
    offer(/撤销|上一步|撤回/, "支持撤销上一分");
    offer(/换场|交换场[地边]/, "增加换场按钮");
    offer(/战绩|赛果|对局记录/, "保存每局赛果");
  } else if (/宠物|寄养|铲屎|护理/.test(topic)) {
    offer(/到期提醒|离店提醒/, "增加离店提醒");
    offer(/护理进度/, "展示每日护理进度");
    offer(/日志导出|导出日志/, "导出护理日志");
  } else if (/手冲|冲煮|咖啡豆/.test(topic)) {
    offer(/风味标签/, "增加风味标签");
    offer(/复用配方|复制配方/, "支持复用配方");
    offer(/评分排序|按评分/, "按评分排序");
  } else if (/预算|支出|记账|收支/.test(topic)) {
    offer(/分类预算/, "设置分类预算");
    offer(/月度趋势|月度对比/, "对比每月收支");
  }
  if (/记录|列表|订单|任务|表格|数据/.test(topic)) {
    offer(/搜索|关键[词字]/, "增加关键词搜索");
    offer(/导出|下载表格/i, "支持 CSV 导出");
  }
  offer(/深色|夜间|暗色|dark mode/i, "增加深色模式切换");
  return [...choices, "优化手机布局", "完善空状态引导", "增加键盘快捷操作"].slice(0, 3);
}
