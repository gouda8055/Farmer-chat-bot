/** Small pure helpers for the admin card screens. */
import type { CardStatus, CardType } from "@/lib/db/schemas";

type Localized = Record<string, string>;

function pick(text: unknown, lang = "en"): string | undefined {
  if (!text || typeof text !== "object") return undefined;
  const t = text as Localized;
  return t[lang] ?? Object.values(t)[0];
}

/** The best title for a card, in the given language (falls back to any language). */
export function cardTitle(type: CardType, body: unknown, lang = "en"): string {
  const b = (body ?? {}) as Record<string, unknown>;
  if (type === "disease") {
    const name = pick(b.name, lang);
    const crop = pick((b.crop as Record<string, unknown> | undefined)?.name, lang);
    return [name, crop && `(${crop})`].filter(Boolean).join(" ") || "Untitled";
  }
  if (type === "scheme") return pick(b.name, lang) ?? "Untitled";
  if (type === "faq") return pick(b.question, lang) ?? "Untitled";
  const first = (b.nodes as { question?: unknown }[] | undefined)?.[0];
  const crop = typeof b.crop === "string" ? `${b.crop}: ` : "";
  return `${crop}${pick(first?.question, lang) ?? "Untitled"}`;
}

/** Today's date as YYYY-MM-DD in India time (the dates farmers and reviewers use). */
export function todayIST(now = new Date()): string {
  return new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
}

export function isOverdue(nextReviewDue: string | null, today: string): boolean {
  return nextReviewDue !== null && nextReviewDue < today;
}

export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type Transition = { to: CardStatus; label: string; needsReviewer?: boolean; tone: "primary" | "danger" | "plain" };

/** Buttons offered for each status (the database enforces the same rules). */
export function allowedTransitions(status: CardStatus): Transition[] {
  switch (status) {
    case "draft":
      return [
        { to: "reviewed", label: "Mark as reviewed", needsReviewer: true, tone: "primary" },
        { to: "archived", label: "Archive", tone: "danger" },
      ];
    case "reviewed":
      return [
        { to: "published", label: "Publish", tone: "primary" },
        { to: "draft", label: "Send back to draft", tone: "plain" },
        { to: "archived", label: "Archive", tone: "danger" },
      ];
    case "published":
      return [
        { to: "draft", label: "Unpublish (back to draft)", tone: "plain" },
        { to: "archived", label: "Archive", tone: "danger" },
      ];
    case "archived":
      return [{ to: "draft", label: "Restore as draft", tone: "plain" }];
  }
}

export const STATUS_STYLE: Record<CardStatus, string> = {
  draft: "bg-amber-100 text-amber-900 border-amber-300",
  reviewed: "bg-sky-100 text-sky-900 border-sky-300",
  published: "bg-green-100 text-green-900 border-green-300",
  archived: "bg-stone-200 text-stone-700 border-stone-300",
};
