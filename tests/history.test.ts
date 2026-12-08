import { beforeEach, describe, expect, it } from "vitest";
import { addHistory, HISTORY_MAX, loadHistory, searchHistory, type HistoryEntry } from "@/app/_components/farmer/history";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
});

const entry = (question: string, title: string): HistoryEntry => ({
  at: "2026-12-08T10:00:00Z",
  question,
  answerId: null,
  answer: { kind: "info", title, language: "en", level: "L4", sections: [], spoken: "", sources: [], buttons: [], escalated: false, chemical_advice: false },
});

describe("My questions (kept on the phone)", () => {
  it("keeps the newest first and at most 50", () => {
    for (let i = 0; i < HISTORY_MAX + 5; i++) addHistory(entry(`q${i}`, "t"));
    const list = loadHistory();
    expect(list).toHaveLength(HISTORY_MAX);
    expect(list[0].question).toBe(`q${HISTORY_MAX + 4}`);
  });

  it("searches the question and the answer title, all words must match", () => {
    const list = [entry("my paddy leaves have spots", "Paddy blast"), entry("pm kisan money", "PM-Kisan")];
    expect(searchHistory(list, "blast").map((e) => e.question)).toEqual(["my paddy leaves have spots"]);
    expect(searchHistory(list, "PADDY spots")).toHaveLength(1);
    expect(searchHistory(list, "paddy kisan")).toHaveLength(0);
    expect(searchHistory(list, "  ")).toHaveLength(2);
  });

  it("survives broken saved data", () => {
    store.set("fab_history", "not json");
    expect(loadHistory()).toEqual([]);
  });
});
