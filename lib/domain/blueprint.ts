import { z } from "zod";
import type { ApprovedBrief } from "./brief";
import { visualRuleSchema } from "./visual";
import { sceneSchema } from "./scene";

export const kinds = [
  "tasks",
  "kanban",
  "ledger",
  "habit",
  "journal",
  "reading",
  "inventory",
  "contacts",
  "fitness",
  "calendar",
  "travel",
  "recipes",
  "links",
  "gallery",
  "landing",
  "shop",
  "focus",
  "calculator",
  "quiz",
  "flashcards",
  "picker",
  "memory",
  "drawing",
  "scene3d",
  "generic",
] as const;
export type Kind = (typeof kinds)[number];
export const looks = ["clean", "soft", "dark", "paper"] as const;
export type Look = (typeof looks)[number];
export const artNames = ["atlas", "dusk", "bake", "coast"] as const;
export type Art = (typeof artNames)[number];
export const fieldTypes = [
  "text",
  "number",
  "date",
  "select",
  "textarea",
  "url",
  "time",
  "email",
  "tel",
] as const;
const short = z.string().trim().min(1).max(60);
const identifier = z
  .string()
  .regex(/^[a-z][a-zA-Z0-9_]{0,29}$/)
  .refine(
    (value) =>
      !Object.hasOwn(Object.prototype, value) &&
      !["prototype", "id", "checks", "done", "star", "example"].includes(value),
  );
const fieldSchema = z
  .object({
    key: identifier,
    label: short,
    type: z.enum(fieldTypes),
    options: z.array(short).min(1).max(16).optional(),
    required: z.boolean().optional(),
  })
  .strict()
  .refine((f) => f.type !== "select" || !!f.options?.length);
const rowSchema = z.record(identifier, z.string().max(3000));
export const sectionSchema = z
  .object({
    id: identifier,
    kind: z.enum(kinds),
    scene: sceneSchema.optional(),
    title: short,
    subtitle: z.string().max(200),
    item: short,
    fields: z.array(fieldSchema).min(1).max(18),
    rows: z.array(rowSchema).max(50),
    initialData: z.enum(["imported", "specified"]).optional(),
    view: z.enum(["list", "cards", "board", "table", "special"]),
    options: z
      .object({
        stats: z.boolean(),
        search: z.boolean(),
        filter: z.boolean(),
        export: z.boolean(),
        weekly: z.boolean().optional(),
        favorites: z.boolean(),
        calendar: z.boolean(),
        chart: z.boolean(),
        minutes: z.number().int().min(1).max(180),
        rest: z.number().int().min(1).max(60),
        budget: z.number().nonnegative().max(1e9),
        art: z.enum(artNames),
        compact: z.boolean(),
      })
      .strict(),
  })
  .strict()
  .refine(
    (s) => s.fields[0]?.key === "title" && new Set(s.fields.map((f) => f.key)).size === s.fields.length,
  )
  .refine((s) => s.view !== "board" || s.fields.some((f) => f.key === "stage" && f.type === "select"));

export const blueprintSchema = z
  .object({
    schema: z.literal(1),
    name: short,
    accent: z.string().regex(/^#[a-f\d]{6}$/i),
    look: z.enum(looks),
    sections: z.array(sectionSchema).min(1).max(6),
    localStyles: z.array(visualRuleSchema).max(100).optional(),
  })
  .strict()
  .refine((p) => new Set(p.sections.map((s) => s.id)).size === p.sections.length);

export type Field = z.infer<typeof fieldSchema>;
export type Section = z.infer<typeof sectionSchema>;
export type Blueprint = z.infer<typeof blueprintSchema>;
export type Row = Record<string, string>;
export type Scores = Partial<Record<Kind, number>>;
export type StyleChoice = Look | "auto";

export interface ImportedData {
  filename: string;
  columns: string[];
  rows: string[][];
}
export type Output = { type: "app"; plan: Blueprint } | { type: "code"; html: string };
export type Engine = "bge" | "lite" | "model" | "manual" | "template" | "restore" | "design";
export const buildSteps = ["understand", "plan", "code", "check", "repair", "save"] as const;
// An operational record only. Never persist prompts, model tokens or diagnostics here.
export const activitySchema = z
  .object({
    step: z.enum(buildSteps),
    elapsed: z.number().int().min(0).max(86_400_000).optional(),
    chars: z.number().int().min(0).max(2_000_000).optional(),
    pages: z.number().int().min(1).max(50).optional(),
    changes: z.number().int().min(1).max(35).optional(),
    route: z.enum(["fallback", "custom"]).optional(),
  })
  .strict();
export type Activity = z.infer<typeof activitySchema>;
export interface Revision {
  id: string;
  created: number;
  request: string;
  summary: string;
  engine: Engine;
  modelName?: string;
  output: Output;
  notes?: string[];
  activity?: Activity[];
  brief?: ApprovedBrief;
}
export interface Project {
  id: string;
  name: string;
  created: number;
  updated: number;
  versions: Revision[];
  checked?: string[];
}
export type StorageState = Record<string, string>;
export const LIMITS = {
  prompt: 3000,
  html: 220000,
  data: 2_000_000,
  upload: 64000,
} as const;
export function latest(project: Project) {
  return project.versions[project.versions.length - 1];
}
