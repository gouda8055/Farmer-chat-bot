import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { buildKnowledge, type CardRow } from "@/lib/ladder/knowledge";
import type { Knowledge } from "@/lib/ladder/types";
import { CARD_TYPES, CARD_TYPE_KEYS, isActiveRegion, type CropEntry, type LexiconEntry, type PesticideRegistryEntry, type RegionPack } from "./schemas";

/**
 * Loads what the bot may use for one region from Supabase (server only, with
 * the service-role client). Cards: only status = published (safety rule 6).
 * Kept in memory for a minute so each question does not re-read everything.
 */
const TTL_MS = 60_000;
const cache = new Map<string, { at: number; kb: Knowledge }>();

async function rows<T>(query: PromiseLike<{ data: T[] | null; error: { message: string } | null }>, what: string): Promise<T[]> {
  const { data, error } = await query;
  if (error) throw new Error(`Could not read ${what}: ${error.message}`);
  return data ?? [];
}

export async function loadKnowledge(db: SupabaseClient, regionCode: string): Promise<Knowledge> {
  const hit = cache.get(regionCode);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.kb;

  const [region] = await rows<{ config: RegionPack; status: string }>(
    db.from("regions").select("config, status").eq("code", regionCode),
    "the region",
  );
  if (!region || !isActiveRegion(region.status)) throw new Error(`Region "${regionCode}" is not available`);

  const cards: CardRow[] = [];
  for (const type of CARD_TYPE_KEYS) {
    const list = await rows<Omit<CardRow, "type">>(
      db
        .from(CARD_TYPES[type].table)
        .select("slug, region_code, body, status, version, last_verified")
        .eq("status", "published")
        .or(`region_code.is.null,region_code.eq.${regionCode}`)
        .range(0, 4999),
      CARD_TYPES[type].table,
    );
    cards.push(...list.map((r) => ({ ...r, type })));
  }
  const registry = await rows<{ body: PesticideRegistryEntry }>(db.from("pesticide_registry").select("body").range(0, 4999), "the pesticide registry");
  const lexicon = await rows<{ region_code: string; body: LexiconEntry }>(
    db.from("lexicon").select("region_code, body").eq("region_code", regionCode).range(0, 9999),
    "the lexicon",
  );
  const crops = await rows<{ body: CropEntry }>(db.from("crops").select("body").range(0, 4999), "crops");
  const sources = await rows<{ id: string; title: string }>(db.from("sources").select("id, title").range(0, 4999), "sources");

  const kb = buildKnowledge({
    region: region.config,
    cards,
    // Rows saved before the research import may have an empty body: they cannot be used.
    registry: registry.map((r) => r.body).filter((b) => b && typeof b.ingredient === "string"),
    lexicon: lexicon.filter((l) => l.body && typeof l.body.term === "string").map((l) => ({ region_code: l.region_code, entry: l.body })),
    crops: crops.map((c) => c.body).filter((c) => c && typeof c.id === "string"),
    sources,
  });
  cache.set(regionCode, { at: Date.now(), kb });
  return kb;
}
