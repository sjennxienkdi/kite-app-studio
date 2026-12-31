import { isSceneGame } from "./scene";
// Explicit capability gaps only. Never use a low similarity score alone
// to change engines or send the prompt away from the device.
export function localGap(prompt: string) {
  const request = prompt.split("\n\n以确认后的方案为准\n")[0];
  const positive = request
    .split(/[，,；;。！!？?\n]/)
    .filter((part) => !/(?:无需|不要|不必|不需要|禁止|不含)/.test(part))
    .join(" ");
  if (
    /云端同步|跨设备同步|多人实时|实时协同|接入支付|在线支付|微信登录|短信验证|用户鉴权|连接数据库|实时天气/.test(
      positive,
    )
  )
    return "当前应用只在本机运行，联网、鉴权或多人同步只能做交互演示。";
  if (/(?:3d|三维|立体模型|参数化建模)/i.test(positive)) {
    if (isSceneGame(positive) || /地形|物理引擎|数据可视化|柱状图|打印报价|分子结构/i.test(positive))
      return "离线模板无法实现这种三维交互，建议改用智能模式定制应用。";
    if (
      !/台灯|桌灯|阅读灯|火箭|机械键盘|键帽|keyboard|rocket|desk lamp|建模工作台|搭建工具|几何体|方块|球体|立方体|建模工具|自由搭建/i.test(
        positive,
      )
    )
      return "离线建模提供键盘、桌灯、火箭和基础几何体。设计新造型请切换到智能模式，或先用基础几何体试搭。";
  }
  if (
    /记录|登记|日志|评分|字段|追踪|tracker|log/i.test(positive) &&
    /冲煮|粉水比|水粉比|研磨度|风味评分|手冲咖啡|疗程|实验记录|寄养护理/.test(positive) &&
    !/做成表格|表格管理|只要表格/.test(positive)
  )
    return "这个场景没有专用的离线模板，下面的草案可能只覆盖部分需求。";
  return "";
}
