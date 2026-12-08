import { describe, expect, it } from "vitest";
import { createEndpointer } from "@/lib/audio/endpoint";

/** Feeds levels every 100 ms; returns the state after each. */
const run = (levels: number[]) => {
  const e = createEndpointer();
  return levels.map((l, i) => e.push(l, i * 100));
};
const loud = (n: number) => Array<number>(n).fill(0.3);
const quiet = (n: number) => Array<number>(n).fill(0.01);

describe("knowing when the farmer stopped speaking", () => {
  it("stops after 1.5 s of quiet that follows speech", () => {
    const s = run([...quiet(5), ...loud(20), ...quiet(15)]);
    expect(s[4]).toBe("waiting");
    expect(s[24]).toBe("speaking");
    expect(s.at(-2)).toBe("speaking");
    expect(s.at(-1)).toBe("done");
  });

  it("short pauses between words do not stop it", () => {
    const s = run([...loud(10), ...quiet(8), ...loud(10), ...quiet(5)]);
    expect(s).not.toContain("done");
  });

  it("a single click or bump is not speech", () => {
    const s = run([0.5, ...quiet(30)]);
    expect(s).not.toContain("speaking");
    expect(s).not.toContain("done");
  });

  it("gives up after 8 s with no speech", () => {
    const s = run(quiet(81));
    expect(s[79]).toBe("waiting");
    expect(s[80]).toBe("no_speech");
  });

  it("stays finished once done", () => {
    const e = createEndpointer();
    let t = 0;
    for (const l of [...loud(10), ...quiet(16)]) e.push(l, (t += 100));
    expect(e.push(0.9, (t += 100))).toBe("done");
  });
});
