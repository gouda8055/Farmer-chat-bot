/**
 * Helpers for the admin "Questions" page: what kind of answer each question got,
 * in plain words, and how times are shown (India time).
 */

export type HowAnswered = "card" | "ai" | "not_sure" | "rule" | "menu";

export const HOW_ANSWERED: Record<HowAnswered, { label: string; color: string }> = {
  card: { label: "Checked card", color: "bg-green-100 text-green-900" },
  ai: { label: "AI advice (not checked)", color: "bg-amber-100 text-amber-900" },
  not_sure: { label: "Not sure → expert", color: "bg-red-100 text-red-900" },
  rule: { label: "Built-in reply", color: "bg-sky-100 text-sky-900" },
  menu: { label: "Menu / follow-up question", color: "bg-stone-200 text-stone-800" },
};

export type Source = { card_type?: string; card_id?: string; source_name?: string; last_verified?: string | null };

export function howAnswered(a: { ladder_level: string; escalated: boolean; sources: Source[] | null; trace: { rule?: string | null } | null }): HowAnswered {
  if (a.escalated) return "not_sure";
  if (a.trace?.rule === "ai_general_advice") return "ai";
  if ((a.sources ?? []).some((s) => s.card_type && s.card_type !== "ai")) return "card";
  if (a.ladder_level === "L1") return "rule";
  return "menu";
}

/** Card ids an answer used (no AI pseudo-source). */
export function cardIds(sources: Source[] | null): string[] {
  return [...new Set((sources ?? []).filter((s) => s.card_type !== "ai" && s.card_id).map((s) => s.card_id as string))];
}

export function indiaTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

/** Start of the period, for the "when" filter. */
export function since(period: string, now = new Date()): Date | null {
  if (period === "today") {
    // Midnight in India (UTC+5:30).
    const ist = new Date(now.getTime() + 330 * 60_000);
    return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - 330 * 60_000);
  }
  const days = { "7d": 7, "30d": 30 }[period];
  return days ? new Date(now.getTime() - days * 86_400_000) : null;
}

/** PostgREST returns a one-to-one embed as an object, sometimes as an array. */
export function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}
