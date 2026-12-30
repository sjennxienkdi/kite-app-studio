import { z } from "zod";
import { blueprintSchema, looks, type Blueprint, type StyleChoice } from "../domain/blueprint";
import { accentIn, extractTitle, inferLook } from "./style";
import { stripFence } from "./code";
import type { PlanResult } from "./planner";

export function proposal(draft: Blueprint, edit: boolean, protectedData = false) {
  return JSON.stringify({
    edit,
    name: draft.name,
    accent: draft.accent,
    look: draft.look,
    existingData: edit || protectedData,
    pages: draft.sections.map((s) => ({
      type: s.kind,
      title: s.title,
      view: s.view,
      description: s.subtitle,
      features: Object.entries(s.options)
        .filter(([, v]) => v === true)
        .map(([k]) => k),
      ...(s.kind === "focus" ? { minutes: s.options.minutes, rest: s.options.rest } : {}),
      ...(s.kind === "ledger" ? { budget: s.options.budget } : {}),
      columns: s.fields.map((f) => ({ label: f.label, type: f.type, choices: f.options })),
    })),
  });
}
const spec = z.object({
  tool: z.literal("compose"),
  name: z.string().trim().min(1).max(45).optional(),
  subtitle: z.string().trim().max(120).optional(),
  accent: z
    .string()
    .regex(/^#[a-f0-9]{6}$/i)
    .optional(),
  look: z.enum(looks).optional(),
  summary: z.string().trim().max(500).optional(),
  rows: z
    .array(z.array(z.union([z.string().max(700), z.number()])).max(18))
    .max(20)
    .optional(),
});

export function refine(
  result: PlanResult,
  raw: string,
  prompt: string,
  style: StyleChoice,
  edit: boolean,
) {
  const data = JSON.parse(stripFence(raw));
  if (data?.tool === "code") return null;
  const patch = spec.parse(data);
  const plan = structuredClone(result.plan);
  const primary = plan.sections[0];
  if (!edit) {
    if (patch.name && !extractTitle(prompt)) plan.name = primary.title = patch.name;
    if (patch.subtitle) primary.subtitle = patch.subtitle;
    if (patch.look && style === "auto" && !inferLook(prompt)) plan.look = patch.look;
    if (patch.accent && !accentIn(prompt)) plan.accent = patch.accent;
    if (
      patch.rows?.length &&
      !primary.initialData &&
      primary.view !== "special" &&
      !/(不要|不含|取消|从零|空白|初始|指定|选项|(?:包含|例如|包括|分别是|习惯有|打卡)[^，。]{1,25}、)/.test(
        prompt,
      )
    ) {
      const rows = patch.rows
        .map((values) => {
          const row: Record<string, string> = {};
          for (const [i, f] of primary.fields.entries()) {
            const v = String(values[i] ?? "");
            if (f.type === "select" && f.options && !f.options.includes(v)) row[f.key] = f.options[0];
            else if (f.type === "number" && !Number.isFinite(Number(v))) row[f.key] = "";
            else if (f.type === "date" && !/^(@-?\d+|\d{4}-\d{2}-\d{2})$/.test(v)) row[f.key] = "@0";
            else row[f.key] = v;
          }
          return row;
        })
        .filter((x) => x.title);
      if (rows.length) primary.rows = rows;
    }
  }
  return {
    plan: blueprintSchema.parse(plan),
    summary: edit ? result.summary : patch.summary || result.summary,
    notes: result.notes,
  };
}
