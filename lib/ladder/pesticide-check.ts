/**
 * Safety rule 2, in TypeScript (the database enforces the same rule on publish).
 * A chemical may be shown only if:
 *  - its registry entry exists and is "approved",
 *  - that entry is for this exact active ingredient + crop + pest (+ region, if set),
 *  - and no banned / restricted / draft_banned entry covers this ingredient here.
 */
import type { PesticideRegistryEntry } from "@/lib/db/schemas";

export type ChemicalToCheck = {
  active_ingredient: string;
  registry_ref: string;
};

export type ChemicalContext = {
  crop_slug: string;
  pest_slug: string;
  region_code: string;
};

export type ChemicalCheck = { allowed: true } | { allowed: false; reason: string };

const BLOCKING = new Set(["banned", "restricted", "draft_banned"]);

export function checkChemical(
  registry: readonly PesticideRegistryEntry[],
  chemical: ChemicalToCheck,
  ctx: ChemicalContext,
): ChemicalCheck {
  const ingredient = chemical.active_ingredient.trim().toLowerCase();
  const entry = registry.find((e) => e.ref === chemical.registry_ref);
  if (!entry) {
    return { allowed: false, reason: `Registry entry "${chemical.registry_ref}" does not exist` };
  }
  if (entry.status !== "approved") {
    return { allowed: false, reason: `Registry entry "${entry.ref}" is ${entry.status}, not approved` };
  }
  if (
    entry.active_ingredient !== ingredient ||
    entry.crop_slug !== ctx.crop_slug ||
    entry.pest_slug !== ctx.pest_slug
  ) {
    return {
      allowed: false,
      reason: `Registry entry "${entry.ref}" is for ${entry.active_ingredient} on ${entry.crop_slug} / ${entry.pest_slug}, not ${ingredient} on ${ctx.crop_slug} / ${ctx.pest_slug}`,
    };
  }
  if (entry.region_code !== null && entry.region_code !== ctx.region_code) {
    return { allowed: false, reason: `Registry entry "${entry.ref}" applies only to region ${entry.region_code}` };
  }
  const block = registry.find(
    (e) =>
      e.active_ingredient === ingredient &&
      BLOCKING.has(e.status) &&
      (e.crop_slug === null || e.crop_slug === ctx.crop_slug) &&
      (e.pest_slug === null || e.pest_slug === ctx.pest_slug) &&
      (e.region_code === null || e.region_code === ctx.region_code),
  );
  if (block) {
    return { allowed: false, reason: `${ingredient} is ${block.status} (registry entry "${block.ref}")` };
  }
  return { allowed: true };
}
