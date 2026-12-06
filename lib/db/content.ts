/**
 * Reads and checks everything under content/ (the research pack layout):
 *
 * content/
 *   shared/                      applies to every region
 *     sources.json               where facts come from
 *     crops.json                 crops with names and aliases
 *     disease_cards/<ID>.json    one disease / pest / deficiency card per file
 *     scheme_cards_central.json  central schemes
 *     pesticide_registry.json    banned, restricted, to-verify and approved chemicals
 *   regions/<code>/              one folder per state
 *     region.json                languages, helplines, districts, mandis…
 *     scheme_cards.json  faq_items.json  decision_trees.json  lexicon.json
 *   gold/*.json                  test questions with the expected answer
 *
 * Used by the import (admin button and scripts/seed.ts) and the tests.
 * Node-only (reads files).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { jsonDiff, type DiffEntry } from "./diff";
import {
  cropFromPack,
  diseaseFromPack,
  faqFromPack,
  lexiconFromPack,
  regionFromPack,
  registryFromPack,
  schemeFromPack,
  sourceFromPack,
  treeFromPack,
  type Ctx,
  type Problem,
} from "./pack";
import { publishProblems } from "./publish-checks";
import {
  CARD_TYPES,
  CardId,
  CropEntry,
  GoldItem,
  LexiconEntry,
  PesticideRegistryEntry,
  RegionPack,
  SourceEntry,
  defaultLanguage,
  formatIssues,
  isActiveRegion,
  type Card,
  type CardStatus,
  type CardType,
} from "./schemas";
import { findMissingTranslations } from "./translations";

export { findMissingTranslations };
export type { Problem };

export type LoadedCard = Card & { file: string };
export type LoadedLexicon = { region_code: string; language: string; entry: LexiconEntry; file: string };

export type ContentPack = {
  sources: SourceEntry[];
  crops: CropEntry[];
  registry: PesticideRegistryEntry[];
  regions: RegionPack[];
  lexicon: LoadedLexicon[];
  cards: LoadedCard[];
  gold: (GoldItem & { file: string })[];
  errors: Problem[];
  warnings: Problem[];
};

function readJson(file: string, ctx: Ctx): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (err) {
    ctx.errors.push({ file: ctx.file, path: "", message: `Not valid JSON: ${(err as Error).message}` });
    return undefined;
  }
}

function validate<T>(schema: z.ZodType<T>, data: unknown, ctx: Ctx, prefix = ""): T | null {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  for (const issue of formatIssues(result.error)) {
    ctx.errors.push({ file: ctx.file, path: [prefix, issue.path].filter(Boolean).join("."), message: issue.message });
  }
  return null;
}

const listJson = (dir: string) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".json"))
        .sort()
        .map((f) => path.join(dir, f))
    : [];

/** Languages a card must be complete in: its region's, or (shared cards) those of every active region. */
export function requiredLanguages(regions: readonly Pick<RegionPack, "code" | "status" | "languages">[], regionCode: string | null): string[] {
  if (regionCode !== null) return regions.find((r) => r.code === regionCode)?.languages.map((l) => l.code) ?? [];
  const active = regions.filter((r) => isActiveRegion(r.status));
  const langs = new Set(active.flatMap((r) => r.languages.map((l) => l.code)));
  return langs.size ? [...langs] : ["en"];
}

export function loadContent(root: string): ContentPack {
  const errors: Problem[] = [];
  const warnings: Problem[] = [];
  const rel = (f: string) => path.relative(root, f) || f;
  const ctxFor = (file: string): Ctx => ({ file: rel(file), errors, warnings });

  const pack: ContentPack = { sources: [], crops: [], registry: [], regions: [], lexicon: [], cards: [], gold: [], errors, warnings };

  /** Reads a JSON file holding a list and converts + checks each item. */
  function eachInList<T>(file: string, schema: z.ZodType<T>, convert: (ctx: Ctx, raw: unknown, i: number) => unknown, add: (item: T, i: number) => void) {
    if (!existsSync(file)) return;
    const ctx = ctxFor(file);
    const data = readJson(file, ctx);
    if (data === undefined) return;
    if (!Array.isArray(data)) {
      errors.push({ file: ctx.file, path: "", message: "Must be a list [ … ]" });
      return;
    }
    data.forEach((raw, i) => {
      const item = validate(schema, convert(ctx, raw, i), ctx, String(i));
      if (item) add(item, i);
    });
  }

  function addCard(ctx: Ctx, type: CardType, converted: { id: unknown; region_code: string | null; body: unknown }, prefix = "") {
    const id = CardId.safeParse(converted.id);
    if (!id.success) {
      errors.push({ file: ctx.file, path: [prefix, "id"].filter(Boolean).join("."), message: `Card ID: ${id.error.issues[0].message}` });
      return;
    }
    const body = validate(CARD_TYPES[type].body as z.ZodType, converted.body, ctx, prefix);
    if (body) pack.cards.push({ type, id: id.data, region_code: converted.region_code, body, file: ctx.file } as LoadedCard);
  }

  function cardList(file: string, type: CardType, convert: (ctx: Ctx, raw: unknown) => { id: unknown; region_code: string | null; body: unknown }) {
    if (!existsSync(file)) return;
    const ctx = ctxFor(file);
    const data = readJson(file, ctx);
    if (data === undefined) return;
    if (!Array.isArray(data)) {
      errors.push({ file: ctx.file, path: "", message: "Must be a list [ … ]" });
      return;
    }
    data.forEach((raw, i) => {
      const itemCtx: Ctx = { file: `${ctx.file} #${i + 1}`, errors, warnings };
      addCard(itemCtx, type, convert(itemCtx, raw));
    });
  }

  // ----- shared -----
  const shared = path.join(root, "shared");
  eachInList(path.join(shared, "sources.json"), SourceEntry, sourceFromPack, (s) => pack.sources.push(s));
  eachInList(path.join(shared, "crops.json"), CropEntry, cropFromPack, (c) => pack.crops.push(c));
  eachInList(path.join(shared, "pesticide_registry.json"), PesticideRegistryEntry, registryFromPack, (e) => pack.registry.push(e));
  for (const file of listJson(path.join(shared, "disease_cards"))) {
    const ctx = ctxFor(file);
    const raw = readJson(file, ctx);
    if (raw === undefined) continue;
    const converted = diseaseFromPack(ctx, raw);
    const fromName = path.basename(file, ".json");
    if (converted.id !== fromName) errors.push({ file: ctx.file, path: "card_id", message: `Card ID "${String(converted.id)}" must match the file name "${fromName}"` });
    addCard(ctx, "disease", converted);
  }
  cardList(path.join(shared, "scheme_cards_central.json"), "scheme", schemeFromPack);

  // ----- regions -----
  const regionsDir = path.join(root, "regions");
  const regionDirs = existsSync(regionsDir)
    ? readdirSync(regionsDir)
        .sort()
        .map((d) => path.join(regionsDir, d))
        .filter((d) => statSync(d).isDirectory())
    : [];
  for (const dir of regionDirs) {
    const code = path.basename(dir);
    const regionFile = path.join(dir, "region.json");
    const ctx = ctxFor(regionFile);
    if (!existsSync(regionFile)) {
      errors.push({ file: ctx.file, path: "", message: "Missing region.json" });
      continue;
    }
    const raw = readJson(regionFile, ctx);
    if (raw === undefined) continue;
    const region = validate(RegionPack, regionFromPack(ctx, raw), ctx);
    if (!region) continue;
    if (region.code !== code) errors.push({ file: ctx.file, path: "code", message: `Code "${region.code}" must match the folder name "${code}"` });
    pack.regions.push(region);

    cardList(path.join(dir, "scheme_cards.json"), "scheme", schemeFromPack);
    cardList(path.join(dir, "faq_items.json"), "faq", faqFromPack);
    cardList(path.join(dir, "decision_trees.json"), "decision_tree", (c, r) => treeFromPack(c, r, code));
    eachInList(
      path.join(dir, "lexicon.json"),
      LexiconEntry,
      (c, r, i) => {
        const { region, entry } = lexiconFromPack(c, r, i);
        if (region !== code) errors.push({ file: c.file, path: `${i}.region`, message: `Must be "${code}" (the folder name)` });
        return entry;
      },
      (entry) => pack.lexicon.push({ region_code: code, language: defaultLanguage(region), entry, file: rel(path.join(dir, "lexicon.json")) }),
    );
  }

  // ----- gold test questions -----
  for (const file of listJson(path.join(root, "gold"))) {
    eachInList(file, GoldItem, (_c, r) => r, (g) => pack.gold.push({ ...g, file: rel(file) }));
  }

  checkContent(pack);
  return pack;
}

/** Cross-checks between files: duplicate IDs, links to cards / sources / crops that do not exist, translations. */
export function checkContent(pack: ContentPack): void {
  const { errors, warnings } = pack;
  const err = (file: string, p: string, message: string) => errors.push({ file, path: p, message });

  const dupes = <T>(items: T[], key: (t: T) => string, label: string, file: (t: T) => string) => {
    const seen = new Set<string>();
    for (const item of items) {
      const k = key(item);
      if (seen.has(k)) err(file(item), "", `${label} "${k}" is used twice`);
      seen.add(k);
    }
  };
  dupes(pack.sources, (s) => s.id, "Source ID", () => "shared/sources.json");
  dupes(pack.crops, (c) => c.id, "Crop ID", () => "shared/crops.json");
  dupes(pack.registry, (r) => r.registry_id, "Registry ID", () => "shared/pesticide_registry.json");
  dupes(pack.cards, (c) => c.id, "Card ID", (c) => c.file);

  const sources = new Set(pack.sources.map((s) => s.id));
  const crops = new Set(pack.crops.map((c) => c.id));
  const regionCodes = new Set(pack.regions.map((r) => r.code));
  const registry = new Set(pack.registry.map((r) => r.registry_id));
  const byType = (types: CardType[]) => new Set(pack.cards.filter((c) => types.includes(c.type)).map((c) => c.id));
  const answerCards = byType(["disease", "scheme"]);
  const schemes = byType(["scheme"]);
  const faqs = byType(["faq"]);
  const trees = byType(["decision_tree"]);

  const needSource = (file: string, p: string, id: string | null | undefined) => {
    if (id && !sources.has(id)) err(file, p, `No source with ID "${id}" in shared/sources.json`);
  };
  const needCrop = (file: string, p: string, id: string | null | undefined, allowAny = false) => {
    if (id && !crops.has(id) && !(allowAny && id === "any")) err(file, p, `No crop with ID "${id}" in shared/crops.json`);
  };
  const needCard = (file: string, p: string, id: string, set = answerCards, what = "disease or scheme card") => {
    if (!set.has(id)) err(file, p, `No ${what} with ID "${id}"`);
  };

  for (const r of pack.registry) needSource("shared/pesticide_registry.json", r.registry_id, r.order_ref);
  for (const r of pack.registry) {
    r.approved_uses.forEach((u, i) => {
      needCrop("shared/pesticide_registry.json", `${r.registry_id}.approved_uses.${i}`, u.crop_id);
      needCard("shared/pesticide_registry.json", `${r.registry_id}.approved_uses.${i}`, u.card_id);
    });
    if (r.region_code && !regionCodes.has(r.region_code)) err("shared/pesticide_registry.json", r.registry_id, `Unknown region "${r.region_code}"`);
  }

  for (const region of pack.regions) {
    const file = `regions/${region.code}/region.json`;
    needSource(file, "price_source", region.price_source?.source_ref);
    needSource(file, "weather_source", region.weather_source?.source_ref);
    for (const crop of region.crops_priority) {
      if (!crops.has(crop)) warnings.push({ file, path: "crops_priority", message: `Crop "${crop}" is not in shared/crops.json yet` });
    }
    if (isActiveRegion(region.status)) {
      for (const m of findMissingTranslations(region, region.languages.map((l) => l.code))) {
        warnings.push({ file, path: m.path, message: `Missing translation: ${m.missing.join(", ")}` });
      }
    }
  }

  for (const l of pack.lexicon) {
    const m = l.entry.maps_to;
    needCrop(l.file, l.entry.term, m.crop_id);
    for (const id of m.card_hint ?? []) needCard(l.file, l.entry.term, id);
    for (const id of m.scheme_hint ?? []) needCard(l.file, l.entry.term, id, schemes, "scheme card");
  }

  for (const c of pack.cards) {
    const f = c.file;
    if (c.region_code !== null && !regionCodes.has(c.region_code)) err(f, "region_codes", `Unknown region "${c.region_code}"`);
    if (c.type === "disease") {
      const b = c.body;
      needCrop(f, "crop.id", b.crop.id, true);
      b.sources.forEach((s, i) => needSource(f, `sources.${i}`, s));
      needSource(f, "etl.source_ref", b.etl?.source_ref);
      for (const k of ["cultural", "mechanical", "biological"] as const) b.ipm[k].forEach((p, i) => needSource(f, `ipm.${k}.${i}.source_ref`, p.source_ref));
      b.ipm.chemical.forEach((ch, i) => {
        needSource(f, `ipm.chemical.${i}.source_ref`, ch.source_ref);
        if (ch.registry_ref && !registry.has(ch.registry_ref)) err(f, `ipm.chemical.${i}.registry_ref`, `No registry entry "${ch.registry_ref}"`);
      });
      b.lookalikes.forEach((id, i) => needCard(f, `lookalikes.${i}`, id));
      b.decision_questions.forEach((q, i) => {
        needCard(f, `decision_questions.${i}.yes`, q.yes);
        needCard(f, `decision_questions.${i}.no`, q.no);
      });
      if (b.related_scheme) needCard(f, "related_scheme", b.related_scheme, schemes, "scheme card");
    }
    if (c.type === "scheme") c.body.sources.forEach((s, i) => needSource(f, `sources.${i}`, s));
    if (c.type === "faq") {
      c.body.card_ids.forEach((id, i) => needCard(f, `card_ids.${i}`, id));
      c.body.sources.forEach((s, i) => needSource(f, `sources.${i}`, s));
    }
    if (c.type === "decision_tree") {
      const b = c.body;
      needCrop(f, "crop", b.crop);
      needCrop(f, "trigger.crop", b.trigger.crop);
      b.nodes.forEach((n, ni) =>
        n.options.forEach((o, oi) => {
          const p = `nodes.${ni}.options.${oi}.next`;
          if (o.next.startsWith("card:")) needCard(f, p, o.next.slice(5));
          else if (o.next.startsWith("tree:")) needCard(f, p, o.next.slice(5), trees, "decision tree");
          else if (o.next.startsWith("set_crop:")) needCrop(f, p, o.next.slice(9));
        }),
      );
    }

    const missing = findMissingTranslations(c.body, requiredLanguages(pack.regions, c.region_code));
    if (missing.length) {
      warnings.push({
        file: f,
        path: "",
        message: `${missing.length} text field(s) missing a translation (${[...new Set(missing.flatMap((m) => m.missing))].join(", ")}). Fill them in /admin before review.`,
      });
    }
  }

  for (const g of pack.gold) {
    // e.g. "card:KA-RAITHA-VIDYA-NIDHI (must say status uncertain)": the ID is the first word.
    const [kind, rest] = g.expected.split(":");
    if (rest === undefined) continue;
    const id = rest.trim().split(/\s/)[0];
    if (kind === "card") needCard(g.file, g.id, id);
    if (kind === "faq") needCard(g.file, g.id, id, faqs, "FAQ");
    if (kind === "tree") needCard(g.file, g.id, id, trees, "decision tree");
  }
}

/** How many cards could be published right now if a reviewer approved them (normally 0 for fresh research). */
export function readiness(pack: ContentPack): { ready: number; blocked: number; reasons: Map<string, number> } {
  const reasons = new Map<string, number>();
  let ready = 0;
  for (const c of pack.cards) {
    const problems = publishProblems(c.type, c.id, c.body, {
      languages: requiredLanguages(pack.regions, c.region_code),
      registry: pack.registry,
      cardStatus: (id) => (pack.cards.some((x) => x.id === id) ? "draft" : undefined),
      region_code: c.region_code,
    }).filter((p) => !/^Linked card .* is draft/.test(p));
    if (problems.length === 0) ready++;
    for (const p of problems) {
      // Group similar reasons: "101 text field(s)…" and "12 text field(s)…" count as one.
      const key = p
        .replace(/^Chemical blocked: .*?: /, "Chemical blocked: ")
        .replace(/^Chemical blocked: \S+( \S+)?( \d\S*)?( [A-Z]{2,3})? (is|has) /, "Chemical blocked: a chemical $4 ")
        .replace(/"[^"]*"/g, "…")
        .replace(/\b\d+\b/g, "N")
        .replace(/Linked card \S+/, "A linked card");
      reasons.set(key, (reasons.get(key) ?? 0) + 1);
    }
  }
  return { ready, blocked: pack.cards.length - ready, reasons };
}

/** What the import should do with one card, given what is already in the database. */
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
      reason: `already ${existing.status} in the database; the import never overwrites reviewed or published cards (edit it in /admin)`,
    };
  }
  const diff = jsonDiff(existing.body, body);
  if (diff.length === 0) return { action: "skip", reason: "unchanged" };
  return { action: "update", diff, id: existing.id, version: existing.version };
}
