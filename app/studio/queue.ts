import { z } from "zod";
import { approvedBriefSchema } from "../../lib/domain/brief";
import { generationSchema, idSchema } from "../../lib/domain/protocol";
import { activitySchema, LIMITS } from "../../lib/domain/blueprint";
import type { BuildInput } from "../ui/Composer";

export const maxPending = 20;
export type Job = { id: string; input: BuildInput };
export type Queue = { items: Job[]; paused: boolean; editing?: string };
export type QueueAction =
  | { type: "append"; job: Job }
  | { type: "move"; id: string; direction: 1 | -1 }
  | { type: "remove" | "start" | "edit"; id: string }
  | { type: "saveEdit"; id: string; prompt: string; model: string }
  | { type: "cancelEdit" | "pause" | "resume" };

export function queueReducer(state: Queue, action: QueueAction): Queue {
  const { items, editing } = state;
  switch (action.type) {
    case "append":
      if (items.length >= maxPending || items.some((job) => job.id === action.job.id)) return state;
      return { ...state, items: [...items, action.job] };
    case "edit":
      return items.some((job) => job.id === action.id) ? { ...state, editing: action.id } : state;
    case "cancelEdit":
      return { ...state, editing: undefined };
    case "saveEdit": {
      const prompt = action.prompt.trim();
      if (editing !== action.id || !prompt || !action.model || prompt.length > LIMITS.prompt)
        return state;
      return {
        ...state,
        editing: undefined,
        items: items.map((job) =>
          job.id === action.id ? { ...job, input: { ...job.input, prompt, model: action.model } } : job,
        ),
      };
    }
    case "start":
      if (state.paused || editing || items[0]?.id !== action.id) return state;
      return { ...state, items: items.slice(1) };
    case "remove": {
      const next = items.filter((job) => job.id !== action.id);
      return {
        items: next,
        paused: next.length > 0 && state.paused,
        editing: editing === action.id ? undefined : editing,
      };
    }
    case "move": {
      const from = items.findIndex((job) => job.id === action.id);
      const to = from + action.direction;
      if (from < 0 || to < 0 || to >= items.length) return state;
      const next = items.slice();
      [next[from], next[to]] = [next[to], next[from]];
      return { ...state, items: next };
    }
    case "pause":
      return items.length ? { ...state, paused: true } : state;
    case "resume":
      return { ...state, paused: false };
  }
}

export function runnable(
  queue: Queue,
  ctx: {
    revision?: string;
    ready?: string;
    blocked: boolean;
    busy: boolean;
    editing: boolean;
    failed: boolean;
  },
) {
  if (
    !ctx.revision ||
    ctx.revision !== ctx.ready ||
    ctx.blocked ||
    ctx.busy ||
    ctx.editing ||
    ctx.failed ||
    queue.paused ||
    queue.editing
  )
    return;
  return queue.items[0];
}

// Store work only for this browser tab. Recovery is always a manual action,
// even when the last run was waiting for its HTTP response.
const input = generationSchema
  .pick({ prompt: true, model: true, style: true, sheet: true })
  .extend({ brief: approvedBriefSchema.optional() });
const job = z.object({ id: idSchema, input }).strict();
const failureEntry = z
  .object({
    id: idSchema,
    prompt: input.shape.prompt,
    model: input.shape.model,
    reason: z.string().max(1600),
    stopped: z.boolean(),
    events: z.array(activitySchema).max(16).optional(),
    time: z.number().int().nonnegative(),
  })
  .strict();
export type FailureEntry = z.infer<typeof failureEntry>;
export const maxFailures = 8;
const snapshot = z
  .object({
    draft: z.string().max(LIMITS.prompt),
    active: job.optional(),
    items: z.array(job).max(maxPending),
    first: z.boolean(),
    failures: z.array(failureEntry).max(maxFailures).optional(),
  })
  .strict();
export type SessionDraft = z.infer<typeof snapshot>;
export const sessionKey = (id: string) => "kite:pending:" + id;
export function recoverSession(value: string | null, committed: string[] = []): SessionDraft {
  const empty = { draft: "", items: [], first: false };
  try {
    if (!value || value.length > 700000) return empty;
    const state = snapshot.parse(JSON.parse(value));
    const seen = new Set(committed);
    if (state.failures) state.failures = state.failures.filter((f) => !seen.has(f.id));
    if (state.active) {
      if (seen.has(state.active.id)) state.active = undefined;
      else seen.add(state.active.id);
    }
    state.items = state.items.filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
    return state;
  } catch {
    return empty;
  }
}
