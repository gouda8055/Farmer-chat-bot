import { describe, expect, it } from "vitest";
import type { PesticideRegistryEntry } from "@/lib/db/schemas";
import { blocksCrop, checkChemical, ingredientOf, sameIngredient } from "@/lib/ladder/pesticide-check";

const entry = (over: Partial<PesticideRegistryEntry>): PesticideRegistryEntry => ({
  registry_id: "reg_tricyclazole",
  active: "Tricyclazole 75 WP",
  ingredient: "tricyclazole",
  status: "approved",
  scope: "all",
  region_code: null,
  approved_uses: [{ crop_id: "paddy", card_id: "PADDY-BLAST" }],
  crops_allowed_notes: [],
  crops_withdrawn: [],
  order_ref: "cibrc_major_uses",
  note: null,
  cibrc_checked_on: "2026-12-01",
  verified: true,
  ...over,
});
const ban = (ingredient: string, over: Partial<PesticideRegistryEntry> = {}) =>
  entry({ registry_id: `reg_${ingredient.replace(/\W+/g, "_")}`, active: ingredient, ingredient, status: "banned", approved_uses: [], ...over });

const chem = {
  active: "Tricyclazole 75 WP",
  ingredient: "tricyclazole",
  registry_ref: "reg_tricyclazole",
  cibrc_label_verified: true,
  pop_match_verified: true,
};
const ctx = { crop_id: "paddy", card_id: "PADDY-BLAST", region_code: "ka", do_not: [] as string[] };
const reason = (r: ReturnType<typeof checkChemical>) => (r.allowed ? "" : r.reason);

describe("ingredient names", () => {
  it("strips the strength and formulation", () => {
    expect(ingredientOf("Tricyclazole 75 WP")).toBe("tricyclazole");
    expect(ingredientOf("Monocrotophos 36% SL")).toBe("monocrotophos");
    expect(ingredientOf("Mancozeb")).toBe("mancozeb");
  });
  it("matches a longer salt name word by word, not part of a word", () => {
    expect(sameIngredient("paraquat", "Paraquat dichloride")).toBe(true);
    expect(sameIngredient("paraquat dichloride", "paraquat")).toBe(true);
    expect(sameIngredient("carbo", "carbofuran")).toBe(false);
  });
});

describe("checkChemical (safety rule 2)", () => {
  it("allows an approved, checked entry for the exact crop + card", () => {
    expect(checkChemical([entry({})], chem, ctx)).toEqual({ allowed: true });
  });
  it("blocks when there is no registry link or the entry is missing", () => {
    expect(reason(checkChemical([entry({})], { ...chem, registry_ref: null }, ctx))).toMatch(/no pesticide registry entry/);
    expect(reason(checkChemical([], chem, ctx))).toMatch(/does not exist/);
  });
  it("blocks entries that are only research (needs verification)", () => {
    expect(reason(checkChemical([entry({ status: "needs_verification" })], chem, ctx))).toMatch(/waiting to be verified/);
  });
  it("blocks an approved entry that no person has checked", () => {
    expect(reason(checkChemical([entry({ verified: false })], chem, ctx))).toMatch(/not been checked by a person/);
  });
  it("blocks another crop or another card", () => {
    expect(checkChemical([entry({})], chem, { ...ctx, crop_id: "maize" }).allowed).toBe(false);
    expect(checkChemical([entry({})], chem, { ...ctx, card_id: "PADDY-SHEATH-BLIGHT" }).allowed).toBe(false);
  });
  it("blocks when the card names a different ingredient than the entry", () => {
    const other = { ...chem, active: "Carbendazim 50 WP", ingredient: "carbendazim" };
    expect(reason(checkChemical([entry({})], other, ctx))).toMatch(/is for tricyclazole/);
  });
  it("blocks when the card has not been checked against the label or the Package of Practices", () => {
    expect(reason(checkChemical([entry({})], { ...chem, cibrc_label_verified: false }, ctx))).toMatch(/CIB&RC label/);
    expect(reason(checkChemical([entry({})], { ...chem, pop_match_verified: false }, ctx))).toMatch(/Package of Practices/);
  });
  it("blocks when any banned or draft-banned entry covers the ingredient, even with an approval", () => {
    expect(reason(checkChemical([entry({}), ban("tricyclazole")], chem, ctx))).toMatch(/banned/);
    expect(reason(checkChemical([entry({}), ban("tricyclazole", { status: "draft_banned" })], chem, ctx))).toMatch(/draft ban/);
  });
  it("applies a regional ban in that region, and to shared cards", () => {
    const tnBan = ban("tricyclazole", { region_code: "tn" });
    expect(checkChemical([entry({}), tnBan], chem, ctx)).toEqual({ allowed: true });
    expect(checkChemical([entry({}), tnBan], chem, { ...ctx, region_code: "tn" }).allowed).toBe(false);
    expect(checkChemical([entry({}), tnBan], chem, { ...ctx, region_code: null }).allowed).toBe(false);
  });
  it("blocks chemicals on the card's own never-recommend list", () => {
    expect(reason(checkChemical([entry({})], chem, { ...ctx, do_not: ["Tricyclazole"] }))).toMatch(/never recommend/);
  });
  it("does not use a regional approval outside its region", () => {
    expect(reason(checkChemical([entry({ region_code: "mh" })], chem, ctx))).toMatch(/only to region mh/);
    expect(checkChemical([entry({ region_code: "ka" })], chem, ctx)).toEqual({ allowed: true });
  });
});

describe("restricted entries", () => {
  const restricted = (over: Partial<PesticideRegistryEntry>) => ban("tricyclazole", { status: "restricted", ...over });
  it("a crop-use withdrawal blocks only the listed crops", () => {
    const r = restricted({ scope: "crop_uses_withdrawn", crops_withdrawn: ["tea", "chilli"] });
    expect(blocksCrop(r, "chilli")).toBe(true);
    expect(blocksCrop(r, "paddy")).toBe(false);
    expect(checkChemical([entry({}), r], chem, ctx)).toEqual({ allowed: true });
  });
  it("blocks every crop when the crop list is empty or cannot be read exactly", () => {
    expect(blocksCrop(restricted({ scope: "crop_uses_withdrawn", crops_withdrawn: [] }), "paddy")).toBe(true);
    expect(blocksCrop(restricted({ scope: "crop_uses_withdrawn", crops_withdrawn: ["raw-eaten fruits and vegetables"] }), "paddy")).toBe(true);
  });
  it("any other restriction blocks every crop", () => {
    expect(blocksCrop(restricted({ scope: "licensed_pco_only" }), "paddy")).toBe(true);
    expect(checkChemical([entry({}), restricted({ scope: "seed_dresser_only" })], chem, ctx).allowed).toBe(false);
  });
  it("approved and needs-verification entries never block", () => {
    expect(blocksCrop(entry({}), "paddy")).toBe(false);
    expect(blocksCrop(entry({ status: "needs_verification" }), "paddy")).toBe(false);
  });
});
