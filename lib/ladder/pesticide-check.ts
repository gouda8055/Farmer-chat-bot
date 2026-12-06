/**
 * Safety rule 2, in TypeScript (the database runs the same rule on publish:
 * public.chemical_problem in the migrations).
 *
 * A chemical may be shown only if ALL of these hold:
 *  1. no banned / draft-banned entry covers its ingredient,
 *  2. no restricted entry covers it on this crop
 *     (a "crop uses withdrawn" entry blocks only the listed crops; any other
 *      restricted entry, or one we cannot read exactly, blocks every crop),
 *  3. it is not on the card's own "never recommend" list,
 *  4. its registry entry exists, is approved and checked by a person,
 *     is for the same ingredient, and lists this exact crop + card (problem),
 *  5. the card says it was checked against the CIB&RC label and the
 *     Package of Practices.
 */
import type { ChemicalOption, PesticideRegistryEntry } from "@/lib/db/schemas";

export type ChemicalContext = {
  crop_id: string;
  card_id: string;
  /** null = a shared card (every region): then only all-India approvals count. */
  region_code: string | null;
  do_not: readonly string[];
};

export type ChemicalCheck = { allowed: true } | { allowed: false; reason: string };

type ChemicalToCheck = Pick<
  ChemicalOption,
  "active" | "ingredient" | "registry_ref" | "cibrc_label_verified" | "pop_match_verified"
>;

/** "Tricyclazole 75 WP" -> "tricyclazole"; "Monocrotophos 36% SL" -> "monocrotophos". */
export function ingredientOf(active: string): string {
  return active
    .trim()
    .replace(/\s+\d[\d.]*\s*%?\s*[A-Za-z]{1,4}$/, "")
    .toLowerCase();
}

/** Same chemical? "paraquat" matches "paraquat dichloride" (word by word, from the start). */
export function sameIngredient(a: string, b: string): boolean {
  const x = a.trim().toLowerCase();
  const y = b.trim().toLowerCase();
  return x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `);
}

const isCropId = (s: string) => /^[a-z0-9]+([_-][a-z0-9]+)*$/.test(s);

/** Does this blocking entry apply on this crop? */
export function blocksCrop(entry: PesticideRegistryEntry, cropId: string): boolean {
  if (entry.status === "banned" || entry.status === "draft_banned") return true;
  if (entry.status !== "restricted") return false;
  const list = entry.crops_withdrawn;
  if (entry.scope === "crop_uses_withdrawn" && list.length > 0 && list.every(isCropId)) {
    return list.includes(cropId);
  }
  return true;
}

const STATUS_WORDS: Record<string, string> = {
  banned: "banned",
  draft_banned: "proposed for a ban (draft ban)",
  restricted: "restricted",
  needs_verification: "still waiting to be verified",
  approved: "approved",
};

export function checkChemical(
  registry: readonly PesticideRegistryEntry[],
  chemical: ChemicalToCheck,
  ctx: ChemicalContext,
): ChemicalCheck {
  const ingredient = chemical.ingredient.trim().toLowerCase();
  const no = (reason: string): ChemicalCheck => ({ allowed: false, reason });

  const block = registry.find(
    (e) =>
      sameIngredient(e.ingredient, ingredient) &&
      (e.region_code === null || ctx.region_code === null || e.region_code === ctx.region_code) &&
      blocksCrop(e, ctx.crop_id),
  );
  if (block) return no(`${chemical.active} is ${STATUS_WORDS[block.status]} (registry entry "${block.registry_id}")`);

  const doNot = ctx.do_not.find((d) => sameIngredient(d, ingredient));
  if (doNot) return no(`${chemical.active} is on this card's "never recommend" list ("${doNot}")`);

  if (!chemical.registry_ref) return no(`${chemical.active} has no pesticide registry entry`);
  const entry = registry.find((e) => e.registry_id === chemical.registry_ref);
  if (!entry) return no(`Registry entry "${chemical.registry_ref}" does not exist`);
  if (entry.status !== "approved") return no(`Registry entry "${entry.registry_id}" is ${STATUS_WORDS[entry.status]}, not approved`);
  if (!entry.verified) return no(`Registry entry "${entry.registry_id}" has not been checked by a person`);
  if (entry.ingredient !== ingredient) {
    return no(`Registry entry "${entry.registry_id}" is for ${entry.ingredient}, not ${ingredient}`);
  }
  if (!entry.approved_uses.some((u) => u.crop_id === ctx.crop_id && u.card_id === ctx.card_id)) {
    return no(`Registry entry "${entry.registry_id}" is not approved for this exact crop + problem (${ctx.crop_id} / ${ctx.card_id})`);
  }
  if (entry.region_code !== null && entry.region_code !== ctx.region_code) {
    return no(`Registry entry "${entry.registry_id}" applies only to region ${entry.region_code}`);
  }
  if (!chemical.cibrc_label_verified) return no(`${chemical.active}: not yet checked against the current CIB&RC label claim`);
  if (!chemical.pop_match_verified) return no(`${chemical.active}: not yet checked against the Package of Practices`);
  return { allowed: true };
}
