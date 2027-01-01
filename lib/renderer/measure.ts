export type InterfaceAudit = { forms: number; controls: number; missingSubmit: number };

export function readAudit(data: unknown): InterfaceAudit | undefined {
  if (!data || typeof data !== "object") return;
  const { forms, controls, missingSubmit } = data as InterfaceAudit;
  if (
    ![forms, controls, missingSubmit].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 1000) ||
    missingSubmit > forms
  )
    return;
  return { forms, controls, missingSubmit };
}

export interface Measurement {
  viewport: number;
  contentWidth: number;
  brokenImages: number;
  audit?: InterfaceAudit;
  layoutNotice?: string;
}

function pixels(n: unknown): n is number {
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 100_000_000;
}

// A host-scaled or initially hidden iframe may report a different CSS viewport.
// Do not turn an inconclusive measurement into a paid model repair or a pass.
export function readMeasurement(
  data: { viewport?: unknown; contentWidth?: unknown; brokenImages?: unknown; audit?: unknown },
  requestedWidth: number,
): Measurement {
  const { viewport, contentWidth, brokenImages } = data;
  const audit = readAudit(data.audit);
  if (
    !pixels(viewport) ||
    !viewport ||
    !pixels(contentWidth) ||
    contentWidth < viewport ||
    !pixels(brokenImages)
  ) {
    return {
      viewport: 0,
      contentWidth: 0,
      brokenImages: pixels(brokenImages) ? brokenImages : 0,
      audit,
      layoutNotice: "页面已启动，未能测量布局。请打开预览核对宽度",
    };
  }
  const metric: Measurement = { viewport, contentWidth, brokenImages, audit };
  // A vertical scrollbar or fractional browser zoom can reduce the usable width.
  if (viewport > requestedWidth + 2 || viewport < requestedWidth - 32) {
    metric.layoutNotice = `实测宽度 ${viewport} px，与目标 ${requestedWidth} px 不同，请打开预览核对`;
  }
  return metric;
}
