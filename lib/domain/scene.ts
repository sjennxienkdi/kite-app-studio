import { z } from "zod";

// Values are world units, Y up. Rotations are extrinsic XYZ, in degrees.
const xyz = (min: number, max: number) => {
  const n = z.number().finite().min(min).max(max);
  return z.tuple([n, n, n]);
};
const id = z
  .string()
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,39}$/)
  .refine((v) => !Object.hasOwn(Object.prototype, v));
const label = z.string().trim().min(1).max(42);
export const shapeTypes = [
  "cube",
  "sphere",
  "cylinder",
  "cone",
  "frustum",
  "torus",
  "prism",
  "keycap",
] as const;
export const partSchema = z
  .object({
    id,
    name: label,
    type: z.enum(shapeTypes),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
    position: xyz(-500, 500),
    size: xyz(0.01, 400),
    rotation: xyz(-360, 360).default([0, 0, 0]),
    finish: z.enum(["matte", "metal", "light"]).default("matte"),
    legends: z
      .array(
        z
          .string()
          .trim()
          .max(8)
          .regex(/^[^\u0000-\u001f]*$/),
      )
      .max(24)
      .optional(),
    ratio: z.number().min(0.05).max(1).optional(),
    // One group is one editable part, even when it contains many keycaps.
    repeat: z
      .object({ count: z.number().int().min(2).max(24), step: xyz(-100, 100) })
      .strict()
      .refine((r) => r.step.some((x) => x !== 0), "阵列间距不能为零")
      .optional(),
  })
  .strict();
export const jointSchema = z
  .object({
    name: label,
    axis: z.enum(["x", "y", "z"]),
    driver: z.literal("brightness").optional(),
    pivot: xyz(-500, 500),
    min: z.number().min(-180).max(0),
    max: z.number().min(0).max(180),
    parts: z.array(id).min(1).max(64),
  })
  .strict()
  .refine((j) => j.min < j.max && new Set(j.parts).size === j.parts.length, "关节角度或部件列表有误");
// Optional for legacy projects. Only an explicit "save shape as version"
// copies these controls into the shareable design.
export const poseSchema = z
  .object({
    camera: z
      .object({
        yaw: z.number().min(-360).max(360),
        pitch: z.number().min(-90).max(90),
        zoom: z.number().min(0.35).max(4),
      })
      .strict(),
    angles: z.record(label, z.number().min(-180).max(180)),
    brightness: z.number().min(25).max(160),
    effect: z.enum(["steady", "pulse", "spectrum"]).optional(),
    wire: z.boolean(),
    light: z.boolean(),
    grid: z.boolean(),
    auto: z.boolean(),
  })
  .strict();
export const sceneSchema = z
  .object({
    objects: z.array(partSchema).min(1).max(64),
    pose: poseSchema.optional(),
    joints: z.array(jointSchema).max(5).default([]),
  })
  .strict()
  .superRefine(({ objects, joints, pose }, ctx) => {
    if (pose)
      for (const [name, v] of Object.entries(pose.angles)) {
        const joint = joints.find((j) => j.name === name);
        if (!joint || v < joint.min || v > joint.max)
          ctx.addIssue({ code: "custom", message: "初始姿态必须引用有效关节和允许的角度" });
      }
    const ids = new Set(objects.map((o) => o.id));
    if (ids.size !== objects.length) ctx.addIssue({ code: "custom", message: "每个构件需要唯一的 id" });
    if (objects.reduce((n, p) => n + (p.repeat?.count ?? 1), 0) > 192)
      ctx.addIssue({ code: "custom", message: "展开阵列后不能超过 192 个实体" });
    for (const p of objects) {
      if (p.legends && (p.type !== "keycap" || p.legends.length > (p.repeat?.count ?? 1)))
        ctx.addIssue({ code: "custom", message: "键帽字的条数不能超过该组的键帽数" });
      if (p.repeat && !["cube", "keycap", "prism"].includes(p.type))
        ctx.addIssue({ code: "custom", message: "仅长方体、键帽和三棱柱支持直线阵列" });
    }
    if (new Set(joints.map((j) => j.name)).size !== joints.length)
      ctx.addIssue({ code: "custom", message: "每个关节需要唯一名称" });
    for (const j of joints)
      for (const p of j.parts)
        if (!ids.has(p)) ctx.addIssue({ code: "custom", message: "关节引用了不存在的构件 " + p });
  });
export type Scene = z.infer<typeof sceneSchema>;
export type Part = z.infer<typeof partSchema>;
export type Vec3 = Part["size"];
