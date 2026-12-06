import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@/lib/db/content";
import {
  CardId,
  ChemicalOption,
  DecisionTreeBody,
  DiseaseCardBody,
  FaqItemBody,
  LexiconEntry,
  PesticideRegistryEntry,
  RegionPack,
  SchemeCardBody,
  formatIssues,
  isSample,
  reviewCycleDays,
} from "@/lib/db/schemas";

const pack = loadContent(path.resolve(import.meta.dirname, "../content"));
const bodyOf = (id: string) => structuredClone(pack.cards.find((c) => c.id === id)!.body) as unknown as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const errorsOf = (r: { success: boolean; error?: unknown }) =>
  r.success ? [] : formatIssues(r.error as Parameters<typeof formatIssues>[0]);
const paths = (r: { success: boolean; error?: unknown }) => errorsOf(r).map((e) => e.path);

describe("card IDs", () => {
  it("are CAPITALS with dashes", () => {
    expect(CardId.safeParse("PADDY-BLAST").success).toBe(true);
    expect(CardId.safeParse("C-PM-KISAN").success).toBe(true);
    for (const bad of ["paddy-blast", "PADDY BLAST", "-PADDY", "PADDY--BLAST", ""]) expect(CardId.safeParse(bad).success).toBe(false);
  });
});

describe("region pack schema", () => {
  const ka = () => structuredClone(pack.regions.find((r) => r.code === "ka")!);
  it("accepts Karnataka", () => {
    expect(errorsOf(RegionPack.safeParse(ka()))).toEqual([]);
  });
  it("rejects an active region with no helplines, and a region with no languages", () => {
    expect(paths(RegionPack.safeParse({ ...ka(), helplines: [] }))).toContain("helplines");
    expect(RegionPack.safeParse({ ...ka(), status: "stub", helplines: [] }).success).toBe(true);
    expect(RegionPack.safeParse({ ...ka(), languages: [] }).success).toBe(false);
  });
  it("only allows known region statuses", () => {
    expect(RegionPack.safeParse({ ...ka(), status: "live" }).success).toBe(false);
  });
});

describe("disease card schema", () => {
  it("accepts a converted card", () => {
    expect(errorsOf(DiseaseCardBody.safeParse(bodyOf("PADDY-BLAST")))).toEqual([]);
  });
  it("requires a dose text for every chemical, and a registry link field", () => {
    const b = bodyOf("PADDY-BLAST");
    delete b.ipm.chemical[0].registry_ref;
    b.ipm.chemical[0].dose_text = "  ";
    expect(paths(DiseaseCardBody.safeParse(b))).toEqual(
      expect.arrayContaining(["ipm.chemical.0.registry_ref", "ipm.chemical.0.dose_text"]),
    );
  });
  it("requires at least one source, symptom and escalation rule", () => {
    const b = bodyOf("PADDY-BLAST");
    b.sources = [];
    b.symptoms = [];
    b.escalate_if = [];
    expect(paths(DiseaseCardBody.safeParse(b))).toEqual(expect.arrayContaining(["sources", "symptoms", "escalate_if"]));
  });
  it("rejects empty translations", () => {
    const b = bodyOf("PADDY-BLAST");
    b.name = {};
    expect(paths(DiseaseCardBody.safeParse(b))).toContain("name");
  });
});

describe("chemical option", () => {
  const chem = { active: "Tricyclazole 75 WP", ingredient: "tricyclazole", dose_text: "0.6 g per litre", source_ref: "niphm_rice", registry_ref: null, cibrc_label_verified: false, pop_match_verified: false };
  it("accepts a chemical with no registry link yet", () => {
    expect(errorsOf(ChemicalOption.safeParse(chem))).toEqual([]);
  });
  it("requires the ingredient to be the start of the product name, in lowercase", () => {
    expect(paths(ChemicalOption.safeParse({ ...chem, ingredient: "carbendazim" }))).toContain("ingredient");
    expect(ChemicalOption.safeParse({ ...chem, ingredient: "Tricyclazole" }).success).toBe(false);
  });
});

describe("scheme card schema", () => {
  it("accepts a converted card", () => {
    expect(errorsOf(SchemeCardBody.safeParse(bodyOf("C-PM-KISAN")))).toEqual([]);
  });
  it("requires benefit amounts to be numbers", () => {
    const b = bodyOf("C-PM-KISAN");
    b.benefits[0].amounts = [{ value: "six thousand", unit: "INR" }];
    expect(paths(SchemeCardBody.safeParse(b))).toContain("benefits.0.amounts.0.value");
  });
  it("only allows known scheme statuses", () => {
    const b = bodyOf("C-PM-KISAN");
    b.scheme_status = "maybe";
    expect(SchemeCardBody.safeParse(b).success).toBe(false);
  });
});

describe("FAQ item schema", () => {
  it("accepts a converted item", () => {
    expect(errorsOf(FaqItemBody.safeParse(bodyOf("FAQ-PMKISAN-AMOUNT")))).toEqual([]);
  });
  it("rejects spoken answers longer than 400 characters", () => {
    const b = bodyOf("FAQ-PMKISAN-AMOUNT");
    b.answer_spoken = { en: "a".repeat(401) };
    expect(errorsOf(FaqItemBody.safeParse(b))[0]).toEqual({ path: "answer_spoken.en", message: expect.stringContaining("400") });
  });
});

describe("decision tree schema", () => {
  const tree = () => ({
    crop: "paddy",
    trigger: { crop: "paddy" },
    nodes: [
      {
        id: "n1",
        question: { en: "Eye-shaped spots?" },
        options: [
          { label: { en: "Yes" }, next: "card:PADDY-BLAST" },
          { label: { en: "No" }, next: "n2" },
        ],
      },
      {
        id: "n2",
        question: { en: "Leaves yellow?" },
        options: [
          { label: { en: "Yes" }, next: "set_crop:paddy" },
          { label: { en: "No" }, next: "escalate" },
        ],
      },
    ],
    native_review: [],
  });
  it("accepts a valid tree", () => {
    expect(errorsOf(DecisionTreeBody.safeParse(tree()))).toEqual([]);
  });
  it("rejects a link to a question that does not exist, and unknown actions", () => {
    const t = tree();
    t.nodes[0].options[1].next = "n9";
    t.nodes[1].options[0].next = "card:paddy blast";
    expect(paths(DecisionTreeBody.safeParse(t))).toEqual(
      expect.arrayContaining(["nodes.0.options.1.next", "nodes.1.options.0.next"]),
    );
  });
  it("rejects a question with only one answer, and duplicate question IDs", () => {
    const t = tree();
    t.nodes[1].id = "n1";
    t.nodes[0].options.pop();
    expect(paths(DecisionTreeBody.safeParse(t))).toEqual(expect.arrayContaining(["nodes", "nodes.0.options"]));
  });
});

describe("pesticide registry schema", () => {
  const ban = () => structuredClone(pack.registry.find((r) => r.status === "banned")!);
  it("accepts every research entry", () => {
    for (const e of pack.registry) expect(errorsOf(PesticideRegistryEntry.safeParse(e))).toEqual([]);
  });
  it("an approved entry needs a person's check, a date and the exact crop + card", () => {
    const e = { ...ban(), status: "approved", verified: false, cibrc_checked_on: null, approved_uses: [] };
    expect(paths(PesticideRegistryEntry.safeParse(e))).toEqual(
      expect.arrayContaining(["verified", "cibrc_checked_on", "approved_uses"]),
    );
  });
});

describe("lexicon schema", () => {
  it("accepts every research word and rejects unknown kinds or empty meanings", () => {
    for (const l of pack.lexicon) expect(LexiconEntry.safeParse(l.entry).success).toBe(true);
    const e = pack.lexicon[0].entry;
    expect(LexiconEntry.safeParse({ ...e, type: "vegetable" }).success).toBe(false);
    expect(LexiconEntry.safeParse({ ...e, maps_to: {} }).success).toBe(false);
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
