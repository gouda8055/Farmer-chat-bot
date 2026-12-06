import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CardFile, DecisionTreeBody, DiseaseCardBody, FaqItemBody, LexiconEntry,
  PesticideRegistryEntry, RegionPack, SchemeCardBody, formatIssues, isSample, reviewCycleDays,
} from "@/lib/db/schemas";

const ka = path.resolve(import.meta.dirname, "../content/regions/ka");
const json = (f: string) => JSON.parse(readFileSync(path.join(ka, f), "utf8"));
const errorsOf = (r: { success: boolean; error?: unknown }) =>
  r.success ? [] : formatIssues(r.error as Parameters<typeof formatIssues>[0]);

describe("region pack schema", () => {
  it("accepts the Karnataka pack", () => {
    expect(errorsOf(RegionPack.safeParse(json("region.json")))).toEqual([]);
  });
  it("rejects a mandi in an unknown district", () => {
    const pack = json("region.json");
    pack.mandis[0].district_slug = "atlantis";
    expect(errorsOf(RegionPack.safeParse(pack))).toContainEqual({
      path: "mandis.0.district_slug",
      message: expect.stringContaining("atlantis"),
    });
  });
  it("rejects a pack with no helplines", () => {
    const pack = json("region.json");
    pack.helplines = [];
    expect(RegionPack.safeParse(pack).success).toBe(false);
  });
});

describe("disease card schema", () => {
  const card = () => json("cards/disease/rice-blast.json");
  it("accepts the sample card", () => {
    expect(errorsOf(CardFile.safeParse(card()))).toEqual([]);
  });
  it("gives a clear error for a bad slug", () => {
    const c = card();
    c.body.crop.slug = "Rice Paddy";
    expect(errorsOf(DiseaseCardBody.safeParse(c.body))).toContainEqual({
      path: "crop.slug",
      message: expect.stringContaining("lowercase"),
    });
  });
  it("requires a dose text and registry ref for every chemical", () => {
    const c = card();
    delete c.body.ipm.chemical[0].registry_ref;
    c.body.ipm.chemical[0].dose_text = "  ";
    const paths = errorsOf(DiseaseCardBody.safeParse(c.body)).map((e) => e.path);
    expect(paths).toContain("ipm.chemical.0.registry_ref");
    expect(paths).toContain("ipm.chemical.0.dose_text");
  });
  it("requires lowercase active ingredients", () => {
    const c = card();
    c.body.ipm.chemical[0].active_ingredient = "Tricyclazole";
    expect(DiseaseCardBody.safeParse(c.body).success).toBe(false);
  });
  it("requires at least one source and one escalation rule", () => {
    const c = card();
    c.body.sources = [];
    c.body.escalate_if = [];
    const paths = errorsOf(DiseaseCardBody.safeParse(c.body)).map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["sources", "escalate_if"]));
  });
  it("rejects empty translations", () => {
    const c = card();
    c.body.names = {};
    expect(errorsOf(DiseaseCardBody.safeParse(c.body)).map((e) => e.path)).toContain("names");
  });
});

describe("scheme card schema", () => {
  it("accepts the sample cards", () => {
    for (const f of ["pm-kisan", "pmfby"]) {
      expect(errorsOf(CardFile.safeParse(json(`cards/scheme/${f}.json`)))).toEqual([]);
    }
  });
  it("requires benefit amounts to be numbers", () => {
    const c = json("cards/scheme/pm-kisan.json");
    c.body.benefits[0].amount = "six thousand";
    expect(errorsOf(SchemeCardBody.safeParse(c.body)).map((e) => e.path)).toContain("benefits.0.amount");
  });
  it("only allows known scheme statuses", () => {
    const c = json("cards/scheme/pm-kisan.json");
    c.body.scheme_status = "maybe";
    expect(SchemeCardBody.safeParse(c.body).success).toBe(false);
  });
});

describe("FAQ item schema", () => {
  const faq = {
    questions: { en: ["What is blast?"] },
    answer_display: { en: "Blast is a fungal disease of rice." },
    answer_spoken: { en: "Blast is a fungal disease of rice." },
    card_refs: [{ card_type: "disease", slug: "rice-blast" }],
    tags: [],
  };
  it("accepts a valid item", () => {
    expect(FaqItemBody.safeParse(faq).success).toBe(true);
  });
  it("rejects spoken answers longer than 400 characters", () => {
    const r = FaqItemBody.safeParse({ ...faq, answer_spoken: { en: "a".repeat(401) } });
    expect(errorsOf(r)[0]).toEqual({ path: "answer_spoken.en", message: expect.stringContaining("400") });
  });
  it("requires at least one source card", () => {
    expect(FaqItemBody.safeParse({ ...faq, card_refs: [] }).success).toBe(false);
  });
});

describe("decision tree schema", () => {
  const tree = () => ({
    title: { en: "Rice leaf spots" },
    crop_slug: "rice",
    start_node: "q1",
    nodes: [
      {
        id: "q1",
        question: { en: "Eye-shaped spots?" },
        options: [
          { label: { en: "Yes" }, result: { card_type: "disease", slug: "rice-blast" } },
          { label: { en: "No" }, escalate: true },
        ],
      },
    ],
  });
  it("accepts a valid tree", () => {
    expect(errorsOf(DecisionTreeBody.safeParse(tree()))).toEqual([]);
  });
  it("rejects a missing start question and broken links", () => {
    const t = tree();
    t.start_node = "nope";
    (t.nodes[0].options[1] as Record<string, unknown>) = { label: { en: "No" }, next: "q9" };
    const paths = errorsOf(DecisionTreeBody.safeParse(t)).map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["start_node", "nodes.0.options.1.next"]));
  });
  it("rejects an answer that does two things at once", () => {
    const t = tree();
    (t.nodes[0].options[0] as Record<string, unknown>).escalate = true;
    expect(errorsOf(DecisionTreeBody.safeParse(t)).map((e) => e.path)).toContain("nodes.0.options.0");
  });
});

describe("pesticide registry and lexicon schemas", () => {
  it("accepts the sample registry", () => {
    for (const e of json("pesticide_registry.json")) expect(PesticideRegistryEntry.safeParse(e).success).toBe(true);
  });
  it("rejects an approved entry without exact crop + pest", () => {
    const e = { ...json("pesticide_registry.json")[0], pest_slug: null };
    expect(errorsOf(PesticideRegistryEntry.safeParse(e))[0].message).toMatch(/exact crop and pest/);
  });
  it("allows a ban that covers all crops", () => {
    const e = { ...json("pesticide_registry.json")[0], ref: "x-ban", status: "banned", crop_slug: null, pest_slug: null };
    expect(PesticideRegistryEntry.safeParse(e).success).toBe(true);
  });
  it("accepts the sample lexicon and rejects unknown kinds", () => {
    for (const e of json("lexicon.json")) expect(LexiconEntry.safeParse(e).success).toBe(true);
    expect(LexiconEntry.safeParse({ ...json("lexicon.json")[0], kind: "vegetable" }).success).toBe(false);
  });
});

describe("helpers", () => {
  it("spots SAMPLE cards", () => {
    expect(isSample({ notice: "SAMPLE — NOT VERIFIED" })).toBe(true);
    expect(isSample({ notice: "Checked by UAS" })).toBe(false);
    expect(isSample({})).toBe(false);
  });
  it("uses the scheme's own review cycle", () => {
    expect(reviewCycleDays("scheme", { review_cycle_days: 60 })).toBe(60);
    expect(reviewCycleDays("disease", {})).toBe(365);
  });
});
