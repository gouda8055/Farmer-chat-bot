/**
 * Builds the bot's Knowledge for one region: only published cards that are
 * shared (no region) or belong to that region, plus the registry, lexicon,
 * crops and source names. Used with database rows (live site) and with the
 * content files (tests).
 */
import type { ContentPack } from "@/lib/db/content";
import type {
  CardType,
  CropEntry,
  LexiconEntry,
  PesticideRegistryEntry,
  RegionPack,
} from "@/lib/db/schemas";
import type { DiseaseItem, FaqItem, Knowledge, SchemeItem, TreeItem } from "./types";

export type CardRow = {
  type: CardType;
  slug: string;
  region_code: string | null;
  body: unknown;
  status: string;
  version: number;
  last_verified: string | null;
};

export type KnowledgeInput = {
  region: RegionPack;
  cards: CardRow[];
  registry: PesticideRegistryEntry[];
  lexicon: { region_code: string; entry: LexiconEntry }[];
  crops: CropEntry[];
  sources: { id: string; title: string }[];
};

export function buildKnowledge(input: KnowledgeInput): Knowledge {
  const code = input.region.code;
  const usable = input.cards.filter((c) => c.status === "published" && (c.region_code === null || c.region_code === code));
  const of = <T,>(type: CardType) =>
    usable
      .filter((c) => c.type === type)
      .map((c) => ({ type, id: c.slug, region_code: c.region_code, body: c.body, version: c.version, last_verified: c.last_verified }) as T);
  return {
    region: input.region,
    diseases: of<DiseaseItem>("disease"),
    schemes: of<SchemeItem>("scheme"),
    faqs: of<FaqItem>("faq"),
    trees: of<TreeItem>("decision_tree"),
    registry: input.registry,
    lexicon: input.lexicon.filter((l) => l.region_code === code).map((l) => l.entry),
    crops: input.crops,
    sources: new Map(input.sources.map((s) => [s.id, s.title])),
  };
}

/**
 * Knowledge straight from the content files. `published` decides which cards
 * count as published (in the files every card is still a draft).
 */
export function knowledgeFromPack(
  pack: ContentPack,
  regionCode: string,
  published: (cardId: string) => boolean,
  lastVerified = "2026-12-01",
): Knowledge {
  const region = pack.regions.find((r) => r.code === regionCode);
  if (!region) throw new Error(`No region ${regionCode} in the content files`);
  return buildKnowledge({
    region,
    cards: pack.cards.map((c) => ({
      type: c.type,
      slug: c.id,
      region_code: c.region_code,
      body: c.body,
      status: published(c.id) ? "published" : "draft",
      version: 1,
      last_verified: published(c.id) ? lastVerified : null,
    })),
    registry: pack.registry,
    lexicon: pack.lexicon,
    crops: pack.crops,
    sources: pack.sources,
  });
}
