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
    /** True when the text came from speech-to-text (saved as a voice question). */
    voice: z.boolean().optional(),
    /** The context of the last answer, for follow-up questions (checked on the server). */
    previous: z
      .object({
        question: z.string().max(500),
        matched: z.string().max(100).nullable(),
        crops: z.array(z.string().max(40)).max(5),
      })
      .nullable()
      .optional(),
  })
  .refine((r) => (r.text !== undefined) !== (r.choice !== undefined), "Send either text or a choice");
export type AskRequest = z.infer<typeof AskRequest>;

export const FeedbackRequest = z.object({
  session_id: z.uuid(),
  answer_id: z.uuid(),
  rating: z.enum(["helpful", "not_helpful"]),
});

/**
 * How the screen should show an answer:
 * question = one step of a yes/no question tree; choices = a list of buttons to pick from;
 * disease / scheme = a full card; info = any other answer (FAQ, rule, "not sure").
 */
export type AnswerKind = "question" | "choices" | "disease" | "scheme" | "info";

/** What the farmer's screen gets (no internal trace). */
export type PublicAnswer = Pick<
  Answer,
  "language" | "level" | "title" | "sections" | "spoken" | "sources" | "buttons" | "escalated" | "chemical_advice" | "context"
> & { kind: AnswerKind };

export type AskReply = { answer: PublicAnswer; answer_id: string | null } | { error: string };

export function answerKind(a: Answer, isScheme: (cardId: string) => boolean): AnswerKind {
  const m = a.matched ?? "";
  if (m.startsWith("tree:") && a.buttons.length > 0) return "question";
  if (m.startsWith("card:")) return isScheme(m.slice(5)) ? "scheme" : "disease";
  if (a.buttons.length > 0 && a.sections.length === 0) return "choices";
  return "info";
}

export function toPublic(a: Answer, isScheme: (cardId: string) => boolean = () => false): PublicAnswer {
  return {
    kind: answerKind(a, isScheme),
    chemical_advice: a.chemical_advice,
    language: a.language,
    level: a.level,
    title: a.title,
    sections: a.sections,
    spoken: a.spoken,
    sources: a.sources,
    buttons: a.buttons,
    escalated: a.escalated,
    context: a.context,
  };
}
