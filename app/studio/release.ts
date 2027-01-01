import type { Measurement } from "../../lib/renderer/measure";

export const screens = [
  { name: "桌面", width: 1280, height: 800 },
  { name: "手机", width: 375, height: 812 },
] as const;
export type CheckResult = { level: "pass" | "warning" | "error"; detail: string };
export function layoutResult(metric: Measurement): CheckResult {
  const overflow = metric.contentWidth - metric.viewport;
  const issues: string[] = [];
  if (metric.layoutNotice) issues.push(metric.layoutNotice);
  if (overflow > 1) issues.push("页面宽出 " + overflow + " px");
  if (metric.brokenImages) issues.push(metric.brokenImages + " 张图片未加载");
  if (metric.audit?.missingSubmit) issues.push("请核对表单的提交入口");
  return issues.length
    ? { level: "warning", detail: issues.join("，") }
    : { level: "pass", detail: "首屏正常，无溢出" };
}
export function contentReview(html: string) {
  const warnings: string[] = [];
  const secret =
    /(?:\b(?:sk-(?:proj-)?|ghp_|github_pat_|AKIA)[a-zA-Z0-9_-]{16,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|(?:api[_-]?key|access[_-]?token|client[_-]?secret)\s*["']?\s*[:=]\s*["'][^"'\s]{10,}["'])/i.test(
      html,
    );
  if (secret) warnings.push("发现疑似密钥，请先在代码中核对并移除。");
  if (
    /<(?:img|video|audio|source|track|embed|script|link)\b[^>]*\b(?:src(?:set)?|href|poster)\s*=\s*['"]?(?!data:|blob:|#|['"])[^\s>]+|url\(\s*['"]?(?:(?:https?:)?\/\/|\/|\.\.?\/)/i.test(
      html,
    )
  )
    warnings.push("存在非内嵌资源，离线打开时可能缺少图片或样式。");
  if (
    /\b(?:fetch|WebSocket|XMLHttpRequest|sendBeacon)\s*\(|<form\b[^>]+\baction\s*=\s*["']?https?:/i.test(
      html,
    )
  )
    warnings.push("代码包含网络请求，独立运行时请确认数据去向。");
  if (!/<meta\b[^>]*\bname\s*=\s*["']?viewport\b/i.test(html))
    warnings.push("缺少移动端视口设置，真机显示比例可能不同。");
  return warnings;
}
export function fileSize(html: string) {
  const kb = new TextEncoder().encode(html).length / 1024;
  return kb >= 1024 ? (kb / 1024).toFixed(1) + " MB" : Math.max(1, Math.ceil(kb)) + " KB";
}
