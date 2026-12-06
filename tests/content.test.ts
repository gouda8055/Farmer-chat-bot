import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findMissingTranslations, loadAllContent, loadRegion, planCardSeed } from "@/lib/db/content";

const contentRoot = path.resolve(import.meta.dirname, "../content");
const kaDir = path.join(contentRoot, "regions/ka");

function copyOfKa(): string {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), "content-")), "ka");
  cpSync(kaDir, dir, { recursive: true });
  return dir;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper edits arbitrary JSON
const edit = (file: string, fn: (j: Record<string, any>) => void) => {
  const j = JSON.parse(readFileSync(file, "utf8"));
  fn(j);
  writeFileSync(file, JSON.stringify(j));
};

describe("content files", () => {
  it("are all valid, with no errors or warnings", () => {
    const regions = loadAllContent(contentRoot);
    expect(regions.map((r) => r.code)).toEqual(["ka"]);
    expect(regions[0].errors).toEqual([]);
    expect(regions[0].warnings).toEqual([]);
  });

  it("include 2 disease and 2 scheme cards for Karnataka, in Kannada and English", () => {
    const ka = loadRegion(kaDir);
    expect(ka.region?.languages.map((l) => l.code).sort()).toEqual(["en", "kn"]);
    expect(ka.cards.filter((c) => c.type === "disease")).toHaveLength(2);
    expect(ka.cards.filter((c) => c.type === "scheme")).toHaveLength(2);
  });

  it("mark every sample card SAMPLE — NOT VERIFIED and as draft", () => {
    for (const c of loadRegion(kaDir).cards) {
      expect((c.body as { notice?: string }).notice).toBe("SAMPLE — NOT VERIFIED");
      expect(c.status).toBe("draft");
    }
  });
});

describe("content checks catch mistakes", () => {
  it("a missing Kannada translation", () => {
    const dir = copyOfKa();
    edit(path.join(dir, "cards/disease/rice-blast.json"), (j) => delete j.body.names.kn);
    expect(loadRegion(dir).errors).toContainEqual(
      expect.objectContaining({ path: "body.names", message: "Missing translation: kn" }),
    );
  });

  it("a slug that does not match the file name", () => {
    const dir = copyOfKa();
    edit(path.join(dir, "cards/scheme/pmfby.json"), (j) => (j.slug = "crop-insurance"));
    expect(loadRegion(dir).errors.map((e) => e.path)).toContain("slug");
  });

  it("broken JSON, with the file name", () => {
    const dir = copyOfKa();
    writeFileSync(path.join(dir, "cards/scheme/pmfby.json"), "{ not json");
    expect(loadRegion(dir).errors[0]).toMatchObject({ file: expect.stringContaining("pmfby.json"), message: expect.stringContaining("Not valid JSON") });
  });

  it("a chemical whose registry entry is banned (warning: cannot be published)", () => {
    const dir = copyOfKa();
    edit(path.join(dir, "pesticide_registry.json"), (j) => {
      (j as unknown as unknown[]).push({
        ref: "tricyclazole-ban", active_ingredient: "tricyclazole", crop_slug: null, pest_slug: null,
        status: "banned", region_code: null, source: { title: "test" }, last_verified: "2026-12-01",
      });
    });
    expect(loadRegion(dir).warnings).toContainEqual(
      expect.objectContaining({ path: "body.ipm.chemical.0", message: expect.stringContaining("banned") }),
    );
  });

  it("an FAQ pointing at a card that does not exist", () => {
    const dir = copyOfKa();
    mkdirSync(path.join(dir, "cards/faq"));
    writeFileSync(
      path.join(dir, "cards/faq/what-is-blast.json"),
      JSON.stringify({
        type: "faq", slug: "what-is-blast", region_code: "ka",
        body: {
          questions: { en: ["what is blast"], kn: ["ಬೆಂಕಿ ರೋಗ ಏನು"] },
          answer_display: { en: "x", kn: "x" }, answer_spoken: { en: "x", kn: "x" },
          card_refs: [{ card_type: "disease", slug: "wheat-rust" }], tags: [],
        },
      }),
    );
    expect(loadRegion(dir).errors).toContainEqual(
      expect.objectContaining({ path: "body.card_refs.0", message: expect.stringContaining("wheat-rust") }),
    );
  });
});

describe("findMissingTranslations", () => {
  it("finds text objects missing a language, at any depth", () => {
    const value = { a: { en: "x", kn: "y" }, list: [{ en: "only english" }], other: { slug: "x" } };
    expect(findMissingTranslations(value, ["en", "kn"])).toEqual([{ path: "list.0", missing: ["kn"] }]);
  });
});

describe("seed plan", () => {
  const body = { names: { en: "x" } };
  it("creates new cards", () => {
    expect(planCardSeed(null, body).action).toBe("create");
  });
  it("updates drafts that changed, with a diff", () => {
    const plan = planCardSeed({ id: "1", status: "draft", version: 2, body: { names: { en: "old" } } }, body);
    expect(plan).toEqual({ action: "update", id: "1", version: 2, diff: [{ path: "names.en", op: "changed", from: "old", to: "x" }] });
  });
  it("skips unchanged drafts", () => {
    expect(planCardSeed({ id: "1", status: "draft", version: 1, body }, body)).toEqual({ action: "skip", reason: "unchanged" });
  });
  it("never overwrites reviewed or published cards", () => {
    for (const status of ["reviewed", "published", "archived"] as const) {
      expect(planCardSeed({ id: "1", status, version: 3, body: {} }, body).action).toBe("skip");
    }
  });
});
