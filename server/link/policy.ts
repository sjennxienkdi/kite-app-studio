import { z } from "zod";
import { generationSchema, type ModelRequest } from "../../lib/domain/protocol";

// The only names visible outside the host. Do not publish private routing prefixes.
export const publicNames = [
  "gpt-6.2-sol",
  "deepseek-v4.1-flash",
  "gpt-6.3-astra",
  "kimi-k3.1-pro",
  "minimax-m4",
] as const;
export const limits = {
  perAddress: 8,
  daily: 30,
  total: 80,
  concurrency: 2,
  input: 128 * 1024,
  output: 96 * 1024,
  timeoutMs: 360_000,
  dayMs: 86_400_000,
};
export type PublicModel = (typeof publicNames)[number];
export function aliases(configured: string[]) {
  const map = new Map<PublicModel, string>();
  for (const name of configured) {
    const alias = publicNames.find((n) => n === name.split("/").at(-1));
    if (alias && !map.has(alias)) map.set(alias, name);
  }
  return map;
}

export const tokenLimit: Record<NonNullable<ModelRequest["task"]>, number> = {
  brief: 1500,
  compose: 1400,
  scene: 6400,
  review: 2400,
  explain: 1600,
  code: 12288,
};
export const requestSchema = generationSchema
  .extend({
    model: z.enum(publicNames),
    task: z.enum(["brief", "compose", "code", "scene", "review", "explain"]),
  })
  .strict()
  .refine((r) => Buffer.byteLength(JSON.stringify(r)) <= limits.input);
export type TrialRequest = z.infer<typeof requestSchema>;

export const jobSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("run"),
      id: z.uuid(),
      visitor: z.string().regex(/^[a-f0-9]{64}$/),
      req: requestSchema,
    })
    .strict(),
  z.object({ kind: z.literal("stop"), id: z.uuid() }).strict(),
]);
export const failureMessages = {
  limited: "此网络地址 24 小时内的智能体验次数已用完，请使用端侧模式。",
  exhausted: "本站智能体验额度已用完，端侧模式仍可用。",
  busy: "智能体验正在处理其他请求，请稍后重试，或切换至端侧模式。",
  offline: "智能服务暂时离线，可用端侧模式生成常用应用。已有版本不受影响。",
  invalid: "这份输入超出在线体验范围，请精简需求、表格或源码。",
  timeout: "模型响应超时，请精简需求后重试。",
  canceled: "本次请求已停止。",
  upstream: "所选模型暂时不可用，请换一个模型或使用端侧模式。",
  length: "输出达到在线体验上限，请把需求拆成几步。",
} as const;
export type Failure = keyof typeof failureMessages;
export const answerSchema = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("state"),
      models: z.array(z.enum(publicNames)).max(publicNames.length),
      full: z.boolean(),
    })
    .strict(),
  z
    .object({ kind: z.literal("data"), id: z.uuid(), text: z.string().min(1).max(limits.output) })
    .strict(),
  z
    .object({
      kind: z.literal("end"),
      id: z.uuid(),
      error: z.enum(Object.keys(failureMessages) as [Failure, ...Failure[]]).optional(),
    })
    .strict(),
]);
export type Job = z.infer<typeof jobSchema>;
export type Answer = z.infer<typeof answerSchema>;
export const challengeContext = "kite-inference-link-v1.";
