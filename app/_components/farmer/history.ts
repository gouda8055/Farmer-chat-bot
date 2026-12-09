import type { PublicAnswer } from "@/lib/ladder/api";

/**
 * "My questions": the farmer's past questions and answers, kept only on this
 * phone (localStorage), newest first. Cleared by "Delete my data".
 */
export type HistoryEntry = { at: string; question: string; answer: PublicAnswer; answerId: string | null };

const KEY = "fab_history";
export const HISTORY_MAX = 50;

export function loadHistory(): HistoryEntry[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? (v as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function addHistory(entry: HistoryEntry): void {
  const list = [entry, ...loadHistory()].slice(0, HISTORY_MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Phone storage full: drop the oldest half and try once more.
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, HISTORY_MAX / 2)));
  }
}

export function searchHistory(list: HistoryEntry[], q: string): HistoryEntry[] {
  const words = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return list;
  return list.filter((e) => {
    const text = `${e.question} ${e.answer.title}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/** Everything this app keeps on the phone about the farmer. */
export const LOCAL_KEYS = [KEY, "fab_last", "fab_session", "fab_tickets", "fab_place"];
