import { z } from "zod";

// A version carries only the creator's confirmed choices, not every option offered by a model.
const text = (max: number) => z.string().trim().min(1).max(max);
export const approvedBriefSchema = z
  .object({
    original: text(3000),
    title: text(60),
    goal: text(260),
    features: z.array(text(180)).min(1).max(10),
    design: text(240),
    decisions: z.array(z.object({ question: text(100), answer: text(410) }).strict()).max(3),
    extra: z.string().trim().max(800),
    engine: text(180),
  })
  .strict();
export type ApprovedBrief = z.infer<typeof approvedBriefSchema>;
