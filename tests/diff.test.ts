import { describe, expect, it } from "vitest";
import { jsonDiff } from "@/lib/db/diff";

describe("jsonDiff", () => {
  it("returns nothing for equal values", () => {
    expect(jsonDiff({ a: [1, { b: "x" }] }, { a: [1, { b: "x" }] })).toEqual([]);
  });
  it("reports changed, added and removed fields with their path", () => {
    expect(jsonDiff({ a: { en: "x" }, gone: 1 }, { a: { en: "y", kn: "z" } })).toEqual([
      { path: "a.en", op: "changed", from: "x", to: "y" },
      { path: "a.kn", op: "added", to: "z" },
      { path: "gone", op: "removed", from: 1 },
    ]);
  });
  it("compares list items by position", () => {
    expect(jsonDiff({ l: ["a", "b"] }, { l: ["a"] })).toEqual([{ path: "l.1", op: "removed", from: "b" }]);
  });
  it("treats a type change as a change", () => {
    expect(jsonDiff({ etl: null }, { etl: { en: "x" } })).toEqual([{ path: "etl", op: "changed", from: null, to: { en: "x" } }]);
  });
});
