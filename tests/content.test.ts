import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { findMissingTranslations, loadContent, planCardSeed, readiness, requiredLanguages } from "@/lib/db/content";

const contentRoot = path.resolve(import.meta.dirname, "../content");
const pack = loadContent(contentRoot);
const card = (id: string) => pack.cards.find((c) => c.id === id)!;

/** A throw-away copy of content/ that a test can break. */
function copyOfContent(): string {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), "content-")), "content");
  cpSync(contentRoot, dir, { recursive: true });
  return dir;
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test helper edits arbitrary JSON
const edit = (file: string, fn: (j: any) => void) => {
  const j = JSON.parse(readFileSync(file, "utf8"));
  fn(j);
  writeFileSync(file, JSON.stringify(j));
};

describe("the research content", () => {
  it("loads with no errors", () => {
    expect(pack.errors).toEqual([]);
  });

  it("has every region, with only Karnataka active", () => {
    expect(pack.regions.map((r) => [r.code, r.status])).toEqual([
      ["ap", "stub"],
      ["ka", "active_draft"],
      ["mh", "stub"],
      ["tg", "stub"],
      ["tn", "stub"],
      ["up", "stub"],
    ]);
  });

  it("has the expected amount of each kind of content", () => {
    const count = (t: string) => pack.cards.filter((c) => c.type === t).length;
    expect(count("disease")).toBe(69);
    expect(count("scheme")).toBe(32);
    expect(count("faq")).toBe(16);
    expect(count("decision_tree")).toBe(4);
    expect(pack.registry).toHaveLength(33);
    expect(pack.crops).toHaveLength(21);
    expect(pack.sources).toHaveLength(48);
    expect(pack.gold).toHaveLength(40);
  });

  it("has no SAMPLE cards left", () => {
    expect(pack.cards.filter((c) => JSON.stringify(c.body).includes("SAMPLE"))).toEqual([]);
  });

  it("approves no chemical yet: research entries all need a person to verify them", () => {
    expect(pack.registry.filter((r) => r.status === "approved")).toEqual([]);
  });

  it("cannot publish any card until people review it", () => {
    expect(readiness(pack).ready).toBe(0);
  });
});

describe("converting the research format", () => {
  it("turns a shared disease card into the standard shape", () => {
    const c = card("PADDY-BLAST");
    expect(c.type).toBe("disease");
    expect(c.region_code).toBeNull();
    const b = c.body as Record<string, unknown>;
    expect(b.name).toEqual({ en: "Blast (leaf and neck)", kn: "ಬೆಂಕಿ ರೋಗ" });
    expect(b.crop).toMatchObject({ id: "paddy", name: { en: "Paddy / Rice", kn: "ಭತ್ತ" } });
    expect(b.etl).toEqual({ text: { en: "Spray at 1–2% neck infection (NRRI advisory)." }, source_ref: "nrri_advisory" });
    expect(b.native_review).toEqual([{ language: "kn", status: "needs_native_review" }]);
  });

  it("works out the active ingredient of each chemical", () => {
    const chem = (card("PADDY-BLAST").body as { ipm: { chemical: { ingredient: string; registry_ref: string }[] } }).ipm.chemical[0];
    expect(chem).toMatchObject({ ingredient: "tricyclazole", registry_ref: "reg_tricyclazole" });
  });

  it("turns an FAQ into the standard shape", () => {
    const f = card("FAQ-PMKISAN-AMOUNT");
    expect(f.body).toMatchObject({
      question: { en: "How much money do I get under PM-KISAN?" },
      card_ids: ["C-PM-KISAN"],
      sources: [],
    });
  });

  it("gives decision trees the region of their folder", () => {
    expect(card("TREE-TUR-WILTING").region_code).toBe("ka");
  });

  it("stores lexicon words in the region's main language", () => {
    expect(pack.lexicon[0]).toMatchObject({ region_code: "ka", language: "kn", entry: { term: "togari", maps_to: { crop_id: "tur" } } });
  });
});

describe("required languages", () => {
  it("uses the region's languages for a regional card", () => {
    expect(requiredLanguages(pack.regions, "mh").sort()).toEqual(["en", "hi", "mr"]);
  });
  it("uses only the active regions' languages for a shared card", () => {
    expect(requiredLanguages(pack.regions, null).sort()).toEqual(["en", "kn"]);
  });
});

describe("content checks catch mistakes", () => {
  const diseaseFile = (dir: string) => path.join(dir, "shared/disease_cards/PADDY-BLAST.json");

  it("a field nobody knows about (nothing is silently dropped)", () => {
    const dir = copyOfContent();
    edit(diseaseFile(dir), (j) => (j.surprise = 1));
    expect(loadContent(dir).errors).toContainEqual(expect.objectContaining({ path: "surprise" }));
  });

  it("a card ID that does not match the file name", () => {
    const dir = copyOfContent();
    edit(diseaseFile(dir), (j) => (j.card_id = "PADDY-BLAST-2"));
    expect(loadContent(dir).errors.map((e) => e.message).join("\n")).toMatch(/must match the file name/);
  });

  it("broken JSON, with the file name", () => {
    const dir = copyOfContent();
    writeFileSync(diseaseFile(dir), "{ not json");
    expect(loadContent(dir).errors[0]).toMatchObject({
      file: expect.stringContaining("PADDY-BLAST.json"),
      message: expect.stringContaining("Not valid JSON"),
    });
  });

  it("a chemical pointing at a registry entry that does not exist", () => {
    const dir = copyOfContent();
    edit(diseaseFile(dir), (j) => (j.ipm.chemical[0].registry_ref = "reg_nothing"));
    expect(loadContent(dir).errors).toContainEqual(
      expect.objectContaining({ path: "ipm.chemical.0.registry_ref", message: expect.stringContaining("reg_nothing") }),
    );
  });

  it("an FAQ pointing at a card that does not exist", () => {
    const dir = copyOfContent();
    edit(path.join(dir, "regions/ka/faq_items.json"), (list) => (list[0].card_ids = ["C-NO-SUCH-SCHEME"]));
    expect(loadContent(dir).errors).toContainEqual(
      expect.objectContaining({ path: "card_ids.0", message: expect.stringContaining("C-NO-SUCH-SCHEME") }),
    );
  });

  it("an unknown source", () => {
    const dir = copyOfContent();
    edit(diseaseFile(dir), (j) => j.sources.push("made_up_source"));
    expect(loadContent(dir).errors.map((e) => e.message)).toContainEqual(expect.stringContaining("made_up_source"));
  });

  it("the same card ID twice", () => {
    const dir = copyOfContent();
    edit(path.join(dir, "regions/ka/faq_items.json"), (list) => list.push(list[0]));
    expect(loadContent(dir).errors.map((e) => e.message)).toContainEqual(expect.stringContaining("used twice"));
  });

  it("a missing Kannada translation is a warning, not an error", () => {
    const dir = copyOfContent();
    edit(diseaseFile(dir), (j) => delete j.symptoms[0].kn);
    const result = loadContent(dir);
    expect(result.errors).toEqual([]);
    expect(result.warnings.filter((w) => w.file.includes("PADDY-BLAST")).map((w) => w.message).join()).toMatch(/kn/);
  });
});

describe("findMissingTranslations", () => {
  it("finds text objects missing a language, at any depth", () => {
    const value = { a: { en: "x", kn: "y" }, list: [{ en: "only english" }], other: { slug: "x" } };
    expect(findMissingTranslations(value, ["en", "kn"])).toEqual([{ path: "list.0", missing: ["kn"] }]);
  });
  it("does not mistake the native-review list for text", () => {
    expect(findMissingTranslations({ native_review: [{ language: "kn", status: "reviewed" }] }, ["en", "kn"])).toEqual([]);
  });
});

describe("import plan for one card", () => {
  const body = { name: { en: "x" } };
  it("creates new cards", () => {
    expect(planCardSeed(null, body).action).toBe("create");
  });
  it("updates drafts that changed, with a diff", () => {
    const plan = planCardSeed({ id: "1", status: "draft", version: 2, body: { name: { en: "old" } } }, body);
    expect(plan).toEqual({ action: "update", id: "1", version: 2, diff: [{ path: "name.en", op: "changed", from: "old", to: "x" }] });
  });
  it("skips unchanged drafts", () => {
    expect(planCardSeed({ id: "1", status: "draft", version: 1, body }, body)).toEqual({ action: "skip", reason: "unchanged" });
  });
  it("never overwrites reviewed, published or archived cards", () => {
    for (const status of ["reviewed", "published", "archived"] as const) {
      expect(planCardSeed({ id: "1", status, version: 3, body: {} }, body).action).toBe("skip");
    }
  });
});
