import { z } from "zod";

export const reviewMarker = "【代码审查修复】";

export function reviewModels(models: string[]) {
  return [...new Set(models.filter((m) => m && m !== "auto" && m !== "local"))];
}

const itemSchema = z
  .object({
    severity: z.enum(["high", "medium", "low"]),
    title: z.string().trim().min(1).max(120),
    evidence: z.string().trim().max(500),
    risk: z.string().trim().max(500),
    fix: z.string().trim().max(500),
    verify: z.string().trim().max(300),
    line: z.number().int().positive().max(1_000_000).optional(),
  })
  .strict();
export const reviewSchema = z
  .object({
    summary: z.string().trim().max(600),
    findings: z.array(itemSchema).max(8),
  })
  .strict();
export type CodeReview = z.infer<typeof reviewSchema>;

export function parseReview(raw: string, source: string): CodeReview {
  const clean = raw
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "");
  const parsed = reviewSchema.parse(JSON.parse(clean));
  // Line numbers come from the actual matching source, not the model.
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const offsets: number[] = [];
  let normalized = "";
  for (const line of lines) {
    offsets.push(normalized.length);
    const cleanLine = line.trim().replace(/\s+/g, " ");
    if (cleanLine) normalized += cleanLine + " ";
  }
  const findings = parsed.findings.flatMap((item) => {
    const needle = item.evidence.replace(/\s+/g, " ").trim();
    if (needle.length < 4 || !item.risk || !item.fix || !item.verify) return [];
    const i = normalized.indexOf(needle);
    if (i < 0) return [];
    // Do not pretend that a repeated snippet uniquely locates the defect.
    const unique = normalized.indexOf(needle, i + 1) < 0;
    const line = unique ? offsets.findLastIndex((start) => start <= i) + 1 : undefined;
    return [{ ...item, line }];
  });
  return { ...parsed, findings };
}
