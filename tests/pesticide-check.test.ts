import { describe, expect, it } from "vitest";
import type { PesticideRegistryEntry } from "@/lib/db/schemas";
import { checkChemical } from "@/lib/ladder/pesticide-check";

const entry = (over: Partial<PesticideRegistryEntry>): PesticideRegistryEntry => ({
  ref: "tricyclazole-rice-blast",
  active_ingredient: "tricyclazole",
  crop_slug: "rice",
  pest_slug: "rice-blast",
  status: "approved",
  region_code: null,
  source: { title: "CIB&RC" },
  last_verified: "2026-12-01",
  ...over,
});
const chem = { active_ingredient: "tricyclazole", registry_ref: "tricyclazole-rice-blast" };
const ctx = { crop_slug: "rice", pest_slug: "rice-blast", region_code: "ka" };

describe("checkChemical (safety rule 2)", () => {
  it("allows an approved ingredient for the exact crop + pest", () => {
    expect(checkChemical([entry({})], chem, ctx)).toEqual({ allowed: true });
  });
  it("blocks when the registry entry does not exist", () => {
    expect(checkChemical([], chem, ctx)).toMatchObject({ allowed: false, reason: expect.stringContaining("does not exist") });
  });
  it("blocks when the entry is for another crop", () => {
    expect(checkChemical([entry({ crop_slug: "wheat" })], chem, ctx).allowed).toBe(false);
  });
  it("blocks when the entry is for another pest", () => {
    expect(checkChemical([entry({ pest_slug: "brown-spot" })], chem, ctx).allowed).toBe(false);
  });
  it("blocks when the card names a different ingredient than the entry", () => {
    expect(checkChemical([entry({})], { ...chem, active_ingredient: "carbendazim" }, ctx).allowed).toBe(false);
  });
  it("blocks entries that are not approved", () => {
    for (const status of ["restricted", "banned", "draft_banned"] as const) {
      expect(checkChemical([entry({ status })], chem, ctx).allowed).toBe(false);
    }
  });
  it("blocks when another row bans the ingredient for all crops", () => {
    const ban = entry({ ref: "tricyclazole-ban", status: "banned", crop_slug: null, pest_slug: null });
    expect(checkChemical([entry({}), ban], chem, ctx)).toMatchObject({ allowed: false, reason: expect.stringContaining("banned") });
  });
  it("blocks when a draft ban covers this crop", () => {
    const draft = entry({ ref: "tri-draft", status: "draft_banned", pest_slug: null });
    expect(checkChemical([entry({}), draft], chem, ctx).allowed).toBe(false);
  });
  it("ignores a ban that only applies to another region", () => {
    const ban = entry({ ref: "tri-ban-pb", status: "banned", crop_slug: null, pest_slug: null, region_code: "pb" });
    expect(checkChemical([entry({}), ban], chem, ctx)).toEqual({ allowed: true });
  });
  it("blocks an entry limited to another region", () => {
    expect(checkChemical([entry({ region_code: "pb" })], chem, ctx).allowed).toBe(false);
  });
  it("matches ingredients regardless of case and spaces", () => {
    expect(checkChemical([entry({})], { ...chem, active_ingredient: " Tricyclazole " }, ctx)).toEqual({ allowed: true });
  });
});
