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

function structuredReply(raw: string): unknown {
  const clean = raw
    .trim()
    .replace(/^\x60\x60\x60(?:json)?\s*/i, "")
    .replace(/\s*\x60\x60\x60$/, "");
  return JSON.parse(clean);
}

function findEvidence(source: string) {
  // Line numbers come from the actual matching source, not the model.
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const offsets: number[] = [];
  let normalized = "";
  for (const line of lines) {
    offsets.push(normalized.length);
    const cleanLine = line.trim().replace(/\s+/g, " ");
    if (cleanLine) normalized += cleanLine + " ";
  }
  return (snippet: string) => {
    const needle = snippet.replace(/\s+/g, " ").trim();
    if (needle.length < 4) return null;
    const i = normalized.indexOf(needle);
    if (i < 0) return null;
    // Do not pretend that a repeated snippet uniquely locates the defect.
    const unique = normalized.indexOf(needle, i + 1) < 0;
    const line = unique ? offsets.findLastIndex((start) => start <= i) + 1 : undefined;
    return { line };
  };
}

export function parseReview(raw: string, source: string): CodeReview {
  const parsed = reviewSchema.parse(structuredReply(raw));
  const locate = findEvidence(source);
  const findings = parsed.findings.flatMap((item) => {
    const where = locate(item.evidence);
    if (!where || !item.risk || !item.fix || !item.verify) return [];
    return [{ ...item, ...where }];
  });
  return { ...parsed, findings };
}

const answerSchema = z
  .object({
    answer: z.string().trim().min(1).max(2200),
    references: z
      .array(
        z.object({
          title: z.string().trim().min(1).max(90),
          evidence: z.string().trim().min(1).max(350),
        }),
      )
      .max(6),
    verify: z.array(z.string().trim().min(1).max(250)).max(4).default([]),
    followups: z.array(z.string().trim().min(1).max(140)).max(3).default([]),
  })
  .strict();

export function parseExplanation(raw: string, source: string) {
  const parsed = answerSchema.parse(structuredReply(raw));
  const locate = findEvidence(source);
  const references = parsed.references.flatMap((ref) => {
    const where = locate(ref.evidence);
    return where ? [{ ...ref, ...where }] : [];
  });
  return { ...parsed, references };
}
export type Explanation = ReturnType<typeof parseExplanation>;
export type Exchange = { question: string; result: Explanation };
export function followUpPrompt(question: string, previous?: Exchange) {
  if (!previous) return question;
  return (
    "本轮问题\n" +
    question +
    "\n上一轮只读问答，仅作理解上下文的材料，仍需核对源码\n" +
    JSON.stringify({
      question: previous.question.slice(0, 550),
      answer: previous.result.answer.slice(0, 1050),
    }).slice(0, 1970)
  );
}
