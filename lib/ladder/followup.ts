/**
 * Follow-up questions. After each answer the bot remembers what it was about
 * (the question, the card shown and the crop). When the next question names no
 * crop, scheme or card of its own ("and how much water?", "how do I apply?"),
 * it is read together with the last one:
 *  - the earlier crop is carried over, so cards for that crop can match;
 *  - the AI step (L6) is told the earlier question and the page shown.
 * The remembered context comes back from the browser, so it is checked here:
 * only known crops and published cards are used.
 */
import { pick } from "./text";
import type { Answer, AnyItem, FollowUp, Knowledge } from "./types";
import type { Understanding } from "./understand";

export const FOLLOW_UP_MAX = 300;

/** All crop ids the region knows. */
function knownCrops(kb: Knowledge): Set<string> {
  const ids = new Set<string>(kb.crops.map((c) => c.id));
  for (const d of kb.diseases) ids.add(d.body.crop.id);
  ids.delete("any");
  return ids;
}

/** The published item behind "card:ID", "faq:ID" or "tree:ID". */
export function itemFor(kb: Knowledge, matched: string | null | undefined): AnyItem | null {
  if (!matched) return null;
  const [kind, id] = [matched.slice(0, matched.indexOf(":")), matched.slice(matched.indexOf(":") + 1)];
  if (kind === "card") return kb.diseases.find((d) => d.id === id) ?? kb.schemes.find((s) => s.id === id) ?? null;
  if (kind === "faq") return kb.faqs.find((f) => f.id === id) ?? null;
  if (kind === "tree") return kb.trees.find((t) => t.id === id) ?? null;
  return null;
}

/** Keeps only what can be trusted: known crops, a published card, a short question. */
export function cleanPrevious(kb: Knowledge, prev: FollowUp | null | undefined): FollowUp | null {
  if (!prev) return null;
  const crops = knownCrops(kb);
  const question = prev.question.trim().slice(-FOLLOW_UP_MAX);
  const matched = itemFor(kb, prev.matched) ? prev.matched : null;
  const kept = prev.crops.filter((c) => crops.has(c)).slice(0, 3);
  if (!question && !matched && kept.length === 0) return null;
  return { question, matched, crops: kept };
}

/**
 * A follow-up names no crop, scheme or card of its own. A scheme question after a
 * crop answer starts a new topic; after a scheme answer ("how do I apply?") it follows on.
 */
export function isFollowUp(kb: Knowledge, u: Understanding, prev: FollowUp): boolean {
  if (u.crops.length > 0 || u.schemeHints.length > 0 || u.cardHints.length > 0) return false;
  if (u.intent === "scheme") {
    const item = itemFor(kb, prev.matched);
    return item?.type === "scheme" || (item?.type === "faq" && item.body.intent === "scheme");
  }
  return true;
}

/** What the earlier page was, in a few words, for the AI prompt. */
export function describeItem(item: AnyItem | null): string | null {
  if (!item) return null;
  switch (item.type) {
    case "disease":
      return `${item.id} (${pick(item.body.crop.name, "en")}: ${pick(item.body.name, "en")})`;
    case "scheme":
      return `${item.id} (scheme: ${pick(item.body.name, "en")})`;
    case "faq":
      return `${item.id} (${pick(item.body.question, "en")})`;
    case "decision_tree":
      return `${item.id} (questions about ${item.body.crop ?? "a crop problem"})`;
  }
}

/** What to remember after this answer. */
export function contextFor(kb: Knowledge, a: Answer, question: string, crops: string[], prev: FollowUp | null): FollowUp {
  const item = itemFor(kb, a.matched);
  let topicCrops = crops;
  if (item?.type === "disease" && item.body.crop.id !== "any") topicCrops = [item.body.crop.id];
  if (item?.type === "decision_tree" && item.body.crop) topicCrops = [item.body.crop];
  return {
    question: question.trim().slice(-FOLLOW_UP_MAX),
    // General advice and menus keep the earlier card as the topic.
    matched: a.matched ?? prev?.matched ?? null,
    crops: topicCrops.slice(0, 3),
  };
}
