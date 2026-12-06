import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PesticideRegistryEntry, isActiveRegion, languageName } from "@/lib/db/schemas";
import type { JsonSchema } from "./form";

export type RegionOption = { code: string; name: string; status: string; languages: { code: string; name: string }[] };

/** Code used in forms and URLs for "shared by every region" (stored as an empty region). */
export const SHARED = "*";

/** Regions with their languages, plus a "Shared — every region" option first. */
export async function loadRegions(supabase: SupabaseClient): Promise<RegionOption[]> {
  const { data } = await supabase.from("regions").select("code, name, languages, status").order("code");
  const regions: RegionOption[] = (data ?? []).map((r) => ({
    code: r.code as string,
    name: (r.name?.en ?? Object.values(r.name ?? {})[0] ?? r.code) as string,
    status: (r.status as string) ?? "active",
    languages: (r.languages as string[]).map((code) => ({ code, name: languageName(code) })),
  }));
  // Shared cards must be complete in the languages of every active region.
  const active = regions.filter((r) => isActiveRegion(r.status));
  const sharedLangs = [...new Set(active.flatMap((r) => r.languages.map((l) => l.code)))];
  const shared: RegionOption = {
    code: SHARED,
    name: "Shared — every region",
    status: "active",
    languages: (sharedLangs.length ? sharedLangs : ["en"]).map((code) => ({ code, name: languageName(code) })),
  };
  return [shared, ...regions];
}

/** Region option for a card's stored region_code (null = shared). */
export function regionFor(regions: RegionOption[], regionCode: string | null): RegionOption | undefined {
  return regions.find((r) => r.code === (regionCode ?? SHARED));
}

/** The pesticide registry as entries (the full entry is kept in the "body" column). */
export async function loadRegistry(supabase: SupabaseClient): Promise<PesticideRegistryEntry[]> {
  const { data } = await supabase.from("pesticide_registry").select("ref, active_ingredient, status, region_code, body");
  return (data ?? []).flatMap((r) => {
    const parsed = PesticideRegistryEntry.safeParse(r.body);
    if (parsed.success) return [parsed.data];
    // Older rows without a full entry still count as blocks (never as approvals).
    return [
      {
        registry_id: r.ref,
        active: r.active_ingredient,
        ingredient: r.active_ingredient,
        status: r.status === "approved" ? "needs_verification" : r.status,
        scope: "all",
        region_code: r.region_code,
        approved_uses: [],
        crops_allowed_notes: [],
        crops_withdrawn: [],
        order_ref: "unknown",
        note: null,
        cibrc_checked_on: null,
        verified: false,
      } as PesticideRegistryEntry,
    ];
  });
}

/** The JSON Schema the admin form is built from (as plain data, so it can be sent to the browser). */
export function formSchema(schema: z.ZodType): JsonSchema {
  return JSON.parse(JSON.stringify(z.toJSONSchema(schema, { unrepresentable: "any" }))) as JsonSchema;
}
