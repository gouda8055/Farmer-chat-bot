/**
 * Reads and checks everything under content/regions/<code>/.
 * Used by the seed script and the tests. Node-only (reads files).
 *
 * content/regions/<code>/
 *   region.json                 region pack
 *   cards/disease/<slug>.json   disease / pest cards
 *   cards/scheme/<slug>.json    scheme cards
 *   cards/faq/<slug>.json       FAQ items            (optional)
 *   cards/decision_tree/<slug>.json decision trees   (optional)
 *   pesticide_registry.json     list of registry entries (optional)
 *   lexicon.json                list of lexicon entries  (optional)
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { checkChemical } from "@/lib/ladder/pesticide-check";
import { jsonDiff, type DiffEntry } from "./diff";
import {
  CARD_TYPE_KEYS,
  CardFile,
  LexiconEntry,
  PesticideRegistryEntry,
  RegionPack,
  formatIssues,
  type CardStatus,
  type CardType,
} from "./schemas";

export type Problem = { file: string; path: string; message: string };

export type LoadedCard = CardFile & { file: string };

export type RegionContent = {
  code: string;
  dir: string;
  region: RegionPack | null;
  cards: LoadedCard[];
  registry: PesticideRegistryEntry[];
  lexicon: LexiconEntry[];
  errors: Problem[];
  warnings: Problem[];
};

function readJson(file: string, errors: Problem[]): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    errors.push({ file, path: "", message: `Not valid JSON: ${(err as Error).message}` });
    return undefined;
  }
}

function validate<T>(schema: z.ZodType<T>, data: unknown, file: string, errors: Problem[], prefix = ""): T | null {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  for (const issue of formatIssues(result.error)) {
    errors.push({ file, path: [prefix, issue.path].filter(Boolean).join("."), message: issue.message });
  }
  return null;
}

/**
 * Finds every { "en": "...", "kn": "..." } text object in a value and reports
 * the region languages that are missing from it.
 */
export function findMissingTranslations(value: unknown, languages: string[], at = ""): { path: string; missing: string[] }[] {
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findMissingTranslations(v, languages, at ? `${at}.${i}` : String(i)));
  }
  if (!value || typeof value !== "object") return [];
  const entries = Object.entries(value);
  const isLocalizedText =
    entries.length > 0 && entries.every(([k, v]) => /^[a-z]{2,3}$/.test(k) && typeof v === "string");
  if (isLocalizedText) {
    const missing = languages.filter((l) => !(l in value));
    return missing.length ? [{ path: at, missing }] : [];
  }
  return entries.flatMap(([k, v]) => findMissingTranslations(v, languages, at ? `${at}.${k}` : k));
}

function listJson(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((f) => path.join(dir, f));
}

export function loadRegion(dir: string): RegionContent {
  const code = path.basename(dir);
  const errors: Problem[] = [];
  const warnings: Problem[] = [];
  const rel = (f: string) => path.relative(process.cwd(), f);

  // Region pack
  const regionFile = path.join(dir, "region.json");
  let region: RegionPack | null = null;
  if (!existsSync(regionFile)) {
    errors.push({ file: rel(regionFile), path: "", message: "Missing region.json" });
  } else {
    region = validate(RegionPack, readJson(regionFile, errors), rel(regionFile), errors);
    if (region && region.code !== code) {
      errors.push({ file: rel(regionFile), path: "code", message: `Code "${region.code}" must match the folder name "${code}"` });
    }
  }
  const languages = region?.languages.map((l) => l.code) ?? [];
  if (region) {
    for (const m of findMissingTranslations(region, languages)) {
      errors.push({ file: rel(regionFile), path: m.path, message: `Missing translation: ${m.missing.join(", ")}` });
    }
  }

  // Registry and lexicon
  const registry: PesticideRegistryEntry[] = [];
  const registryFile = path.join(dir, "pesticide_registry.json");
  if (existsSync(registryFile)) {
    const parsed = validate(z.array(PesticideRegistryEntry), readJson(registryFile, errors), rel(registryFile), errors);
    if (parsed) registry.push(...parsed);
    const refs = registry.map((r) => r.ref);
    for (const dup of refs.filter((r, i) => refs.indexOf(r) !== i)) {
      errors.push({ file: rel(registryFile), path: "", message: `Registry ref "${dup}" is used twice` });
    }
  }
  const lexicon: LexiconEntry[] = [];
  const lexiconFile = path.join(dir, "lexicon.json");
  if (existsSync(lexiconFile)) {
    const parsed = validate(z.array(LexiconEntry), readJson(lexiconFile, errors), rel(lexiconFile), errors);
    if (parsed) {
      lexicon.push(...parsed);
      parsed.forEach((e, i) => {
        if (e.region_code !== code) errors.push({ file: rel(lexiconFile), path: `${i}.region_code`, message: `Must be "${code}"` });
        if (languages.length && !languages.includes(e.language)) {
          errors.push({ file: rel(lexiconFile), path: `${i}.language`, message: `"${e.language}" is not a language of this region` });
        }
      });
    }
  }

  // Cards
  const cards: LoadedCard[] = [];
  const cardsDir = path.join(dir, "cards");
  if (existsSync(cardsDir)) {
    for (const folder of readdirSync(cardsDir).sort()) {
      const full = path.join(cardsDir, folder);
      if (!statSync(full).isDirectory()) continue;
      if (!CARD_TYPE_KEYS.includes(folder as CardType)) {
        errors.push({ file: rel(full), path: "", message: `Unknown card folder. Use one of: ${CARD_TYPE_KEYS.join(", ")}` });
        continue;
      }
      for (const file of listJson(full)) {
        const card = validate(CardFile, readJson(file, errors), rel(file), errors);
        if (!card) continue;
        const slugFromName = path.basename(file, ".json");
        if (card.type !== folder) errors.push({ file: rel(file), path: "type", message: `Card type "${card.type}" is in the "${folder}" folder` });
        if (card.slug !== slugFromName) errors.push({ file: rel(file), path: "slug", message: `Slug "${card.slug}" must match the file name "${slugFromName}"` });
        if (card.region_code !== code) errors.push({ file: rel(file), path: "region_code", message: `Must be "${code}"` });
        if (card.status !== "draft") {
          warnings.push({ file: rel(file), path: "status", message: `Says "${card.status}" but files are always loaded as drafts; review and publish in /admin` });
        }
        for (const m of findMissingTranslations(card.body, languages)) {
          errors.push({ file: rel(file), path: `body.${m.path}`, message: `Missing translation: ${m.missing.join(", ")}` });
        }
        cards.push({ ...card, file: rel(file) });
      }
    }
  }

  // Cross-checks between cards
  const seen = new Set<string>();
  for (const c of cards) {
    const key = `${c.type}:${c.slug}`;
    if (seen.has(key)) errors.push({ file: c.file, path: "slug", message: `Another ${c.type} card already uses "${c.slug}"` });
    seen.add(key);
  }
  for (const c of cards) {
    if (c.type === "disease") {
      c.body.ipm.chemical.forEach((chem, i) => {
        const check = checkChemical(registry, chem, {
          crop_slug: c.body.crop.slug,
          pest_slug: c.body.pest_slug,
          region_code: code,
        });
        if (!check.allowed) {
          warnings.push({ file: c.file, path: `body.ipm.chemical.${i}`, message: `Cannot be published yet: ${check.reason}` });
        }
      });
    }
    const refs =
      c.type === "faq"
        ? c.body.card_refs.map((r, i) => ({ ...r, at: `body.card_refs.${i}` }))
        : c.type === "decision_tree"
          ? c.body.nodes.flatMap((n, ni) =>
              n.options.flatMap((o, oi) => (o.result ? [{ ...o.result, at: `body.nodes.${ni}.options.${oi}.result` }] : [])),
            )
          : [];
    for (const r of refs) {
      if (!seen.has(`${r.card_type}:${r.slug}`)) {
        errors.push({ file: c.file, path: r.at, message: `No ${r.card_type} card with slug "${r.slug}" in this region` });
      }
    }
  }

  return { code, dir, region, cards, registry, lexicon, errors, warnings };
}

export function loadAllContent(contentRoot: string): RegionContent[] {
  const regionsDir = path.join(contentRoot, "regions");
  if (!existsSync(regionsDir)) return [];
  return readdirSync(regionsDir)
    .sort()
    .map((d) => path.join(regionsDir, d))
    .filter((d) => statSync(d).isDirectory())
    .map(loadRegion);
}

/** What the seed should do with one card file, given what is already in the database. */
export type SeedPlan =
  | { action: "create"; diff: DiffEntry[] }
  | { action: "update"; diff: DiffEntry[]; id: string; version: number }
  | { action: "skip"; reason: string };

export function planCardSeed(
  existing: { id: string; status: CardStatus; version: number; body: unknown } | null,
  body: unknown,
): SeedPlan {
  if (!existing) return { action: "create", diff: [{ path: "", op: "added" }] };
  if (existing.status !== "draft") {
    return {
      action: "skip",
      reason: `already ${existing.status} in the database; the seed never overwrites reviewed or published cards (edit it in /admin)`,
    };
  }
  const diff = jsonDiff(existing.body, body);
  if (diff.length === 0) return { action: "skip", reason: "unchanged" };
  return { action: "update", diff, id: existing.id, version: existing.version };
}
