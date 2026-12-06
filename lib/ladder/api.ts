/** Request / reply shapes for /api/ask and /api/feedback (shared by server and browser). */
import { z } from "zod";
import type { Answer } from "./types";

export const ChoiceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tree"), tree_id: z.string().max(80).nullable(), next: z.string().max(80) }),
  z.object({ kind: z.literal("card"), card_type: z.enum(["disease", "scheme"]), card_id: z.string().max(80) }),
]);

export const AskRequest = z
  .object({
    session_id: z.uuid(),
    region: z.string().regex(/^[a-z]{2,3}$/).optional(),
    language: z.string().regex(/^[a-z]{2,3}$/),
    text: z.string().trim().max(500).optional(),
    choice: ChoiceSchema.optional(),
    /** The button text, saved as the farmer's message when a button was tapped. */
    label: z.string().max(200).optional(),
  })
  .refine((r) => (r.text !== undefined) !== (r.choice !== undefined), "Send either text or a choice");
export type AskRequest = z.infer<typeof AskRequest>;

export const FeedbackRequest = z.object({
  session_id: z.uuid(),
  answer_id: z.uuid(),
  rating: z.enum(["helpful", "not_helpful"]),
});

/** What the farmer's screen gets (no internal trace). */
export type PublicAnswer = Pick<
  Answer,
  "language" | "level" | "title" | "sections" | "spoken" | "sources" | "buttons" | "escalated"
>;

export type AskReply = { answer: PublicAnswer; answer_id: string | null } | { error: string };

export function toPublic(a: Answer): PublicAnswer {
  return {
    language: a.language,
    level: a.level,
    title: a.title,
    sections: a.sections,
    spoken: a.spoken,
    sources: a.sources,
    buttons: a.buttons,
    escalated: a.escalated,
  };
}
