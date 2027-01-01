import { z } from "zod";
import { approvedBriefSchema } from "./brief";
import { activitySchema, blueprintSchema, LIMITS, looks, type StorageState } from "./blueprint";

export const idSchema = z.string().uuid();
const html = z.string().trim().min(1).max(LIMITS.html);
export const generationSchema = z
  .object({
    model: z.string().min(1).max(180),
    task: z.enum(["code", "compose", "brief", "scene", "review", "explain"]).optional(),
    prompt: z.string().trim().min(1).max(LIMITS.prompt),
    style: z.enum(["auto", ...looks]),
    previous: html.optional(),
    diagnostic: z.string().max(1600).optional(),
    sheet: z
      .object({
        filename: z.string().max(256),
        columns: z.array(z.string().max(28)).max(16),
        rows: z.array(z.array(z.string().max(3000)).max(16)).max(50),
      })
      .optional(),
  })
  .strict();
export type ModelRequest = z.infer<typeof generationSchema>;
export type StreamEvent =
  | { type: "delta"; text: string }
  | { type: "error"; message: string }
  | { type: "done" };
export type Settings = { product: string; models: string[]; defaultModel: string; version: string };
export type Snapshot = { state: StorageState; version: number };
export type Patch = { clear: boolean; changes: Record<string, string | null> };
export type StateUpdate = Patch & { base: number; operationId?: string };
export const reviewChangeSchema = z
  .object({
    revisionId: idSchema,
    key: z.string().regex(/^(?:feature[0-9]|choice[0-2]|request|save|mobile|extra)$/),
    checked: z.boolean(),
  })
  .strict();
export type ReviewChange = z.infer<typeof reviewChangeSchema>;

export const revisionSchema = z
  .object({
    id: idSchema,
    created: z.number().int().nonnegative().safe(),
    request: z.string().min(1).max(LIMITS.prompt),
    summary: z.string().max(1500),
    engine: z.enum(["bge", "lite", "model", "manual", "template", "design", "restore"]),
    modelName: z.string().max(180).optional(),
    notes: z.array(z.string().max(600)).max(8).optional(),
    activity: z.array(activitySchema).min(1).max(16).optional(),
    brief: approvedBriefSchema.optional(),
    output: z.discriminatedUnion("type", [
      z.object({ type: z.literal("app"), plan: blueprintSchema }).strict(),
      z.object({ type: z.literal("code"), html }).strict(),
    ]),
  })
  .strict();
export const commitSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(60),
    base: idSchema.nullable(),
    revision: revisionSchema,
  })
  .strict();
export type Commit = z.infer<typeof commitSchema>;
export const renameSchema = z.object({ name: z.string().trim().min(1).max(60) }).strict();
// Validate raw keys before normalization. Some record parsers silently omit
// __proto__, which would turn a rejected write into a partial success.
function storageEntries<T extends z.ZodType>(value: T, limit: number) {
  return z.preprocess(
    (raw, ctx) => {
      if (raw && typeof raw === "object" && !Array.isArray(raw)) {
        const keys = Object.keys(raw);
        if (
          keys.length > limit ||
          keys.some((k) => ["__proto__", "constructor", "prototype"].includes(k))
        ) {
          ctx.addIssue({ code: "custom", message: "存储键名或数量不符合要求。" });
          return z.NEVER;
        }
      }
      return raw;
    },
    z.record(z.string().max(300), value),
  );
}
const stored = z.string().max(LIMITS.data);
export const storageSchema = storageEntries(stored, 300).refine(
  (x) => JSON.stringify(x).length <= LIMITS.data,
);
export const changesSchema = storageEntries(stored.nullable(), 600);
// The portable document intentionally has no destination project ID.
export const backupLimit = 20_000_000;
export const backupSchema = z
  .object({
    format: z.literal("kite.project"),
    version: z.literal(1),
    name: renameSchema.shape.name,
    versions: z.array(revisionSchema).min(1).max(500),
    state: storageSchema,
  })
  .strict();
export type ProjectBackup = z.infer<typeof backupSchema>;
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
