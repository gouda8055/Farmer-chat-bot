/**
 * Loads the checked research content (lib/db/content.ts) into the database.
 * Used by the "Import content" page in /admin and by scripts/seed.ts.
 *
 * Safety:
 *  - If ANY file has an error, nothing is written.
 *  - Cards always arrive as drafts. A card that a person has already reviewed,
 *    published or archived is never overwritten.
 *  - A pesticide registry entry a person has approved is not overwritten,
 *    unless the file now bans or restricts it (stricter always wins).
 *  - Rows that did not change are not touched, so the audit log stays readable.
 *  - Nothing is ever deleted.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ContentPack, Problem } from "./content";
import { planCardSeed } from "./content";
import { jsonDiff } from "./diff";
import { CARD_TYPES, CARD_TYPE_KEYS, lexiconCanonical, lexiconKind, type CardStatus, type CardType } from "./schemas";

export type Tally = { created: number; updated: number; unchanged: number; skipped: number };
export type ImportReport = {
  ok: boolean;
  errors: Problem[];
  tallies: Record<string, Tally>;
  skipped: { what: string; reason: string }[];
  failed: { what: string; message: string }[];
  notInFiles: number;
};

const tally = (): Tally => ({ created: 0, updated: 0, unchanged: 0, skipped: 0 });
const same = (a: unknown, b: unknown) => jsonDiff(a, b).length === 0;

type Row = Record<string, unknown>;

async function all(db: SupabaseClient, table: string, columns: string): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(columns).range(from, from + 999);
    if (error) throw new Error(`Reading ${table}: ${error.message}`);
    rows.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < 1000) return rows;
  }
}

/** Runs async jobs a few at a time. */
async function inBatches<T>(items: T[], size: number, job: (item: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(job));
}

export async function importContent(
  db: SupabaseClient,
  pack: ContentPack,
  opts: { note?: string; actor?: { id: string | null; email: string | null } } = {},
): Promise<ImportReport> {
  const note = opts.note ?? "Imported from content/ files";
  const report: ImportReport = { ok: false, errors: pack.errors, tallies: {}, skipped: [], failed: [], notInFiles: 0 };
  if (pack.errors.length) return report;
  const t = (name: string) => (report.tallies[name] ??= tally());
  const fail = (what: string, message: string) => report.failed.push({ what, message });

  /** Insert new rows, update changed rows, leave the rest. */
  async function sync(table: string, label: string, key: string, wanted: Row[], compare: string[], allowUpdate?: (old: Row, row: Row) => string | null) {
    const existing = new Map((await all(db, table, [key, ...compare].join(", "))).map((r) => [String(r[key]), r]));
    await inBatches(wanted, 10, async (row) => {
      const old = existing.get(String(row[key]));
      const name = `${label} ${String(row[key])}`;
      if (!old) {
        const { error } = await db.from(table).insert(row);
        if (error) fail(name, error.message);
        else t(label).created++;
        return;
      }
      if (compare.every((c) => same(old[c] ?? null, row[c] ?? null))) {
        t(label).unchanged++;
        return;
      }
      const refuse = allowUpdate?.(old, row);
      if (refuse) {
        t(label).skipped++;
        report.skipped.push({ what: name, reason: refuse });
        return;
      }
      const { error } = await db.from(table).update(row).eq(key, row[key] as string);
      if (error) fail(name, error.message);
      else t(label).updated++;
    });
  }

  try {
    // Regions
    await sync(
      "regions",
      "regions",
      "code",
      pack.regions.map((r) => ({ code: r.code, name: r.name, languages: r.languages.map((l) => l.code), status: r.status, config: r })),
      ["name", "languages", "status", "config"],
    );

    // Sources
    await sync(
      "sources",
      "sources",
      "id",
      pack.sources.map((s) => ({ id: s.id, title: s.title, url: s.url, type: s.type, note: s.note ?? null })),
      ["title", "url", "type", "note"],
    );

    // Crops (shared by every region)
    await sync(
      "crops",
      "crops",
      "slug",
      pack.crops.map((c) => ({ slug: c.id, region_code: null, names: c.name, aliases: c.aliases, scientific: c.scientific, body: c })),
      ["region_code", "names", "aliases", "scientific", "body"],
    );

    // Pesticide registry
    const sourceById = new Map(pack.sources.map((s) => [s.id, s]));
    const BLOCKING = new Set(["banned", "draft_banned", "restricted"]);
    await sync(
      "pesticide_registry",
      "pesticide registry",
      "ref",
      pack.registry.map((e) => ({
        ref: e.registry_id,
        active_ingredient: e.ingredient,
        status: e.status,
        region_code: e.region_code,
        source_title: sourceById.get(e.order_ref)?.title ?? e.order_ref,
        source_url: sourceById.get(e.order_ref)?.url ?? null,
        last_verified: e.cibrc_checked_on,
        notes: e.note,
        body: e,
      })),
      ["active_ingredient", "status", "region_code", "body"],
      (old, row) =>
        old.status === "approved" && !BLOCKING.has(String(row.status))
          ? "approved by a person in /admin; the file does not ban it, so the approval is kept"
          : null,
    );

    // Lexicon
    const lexRows = pack.lexicon.map((l) => ({
      region_code: l.region_code,
      language: l.language,
      term: l.entry.term,
      canonical: lexiconCanonical(l.entry),
      kind: lexiconKind(l.entry),
      notes: l.entry.note,
      script: l.entry.script,
      body: l.entry,
    }));
    const lexKey = (r: Row) => [r.region_code, r.language, r.term, r.canonical].join("|");
    const existingLex = new Map((await all(db, "lexicon", "id, region_code, language, term, canonical, kind, notes, script, body")).map((r) => [lexKey(r), r]));
    const seenLex = new Set<string>();
    await inBatches(lexRows, 10, async (row) => {
      const k = lexKey(row);
      if (seenLex.has(k)) {
        t("lexicon").skipped++;
        report.skipped.push({ what: `lexicon "${row.term}"`, reason: "the same word with the same meaning is listed twice in the file" });
        return;
      }
      seenLex.add(k);
      const old = existingLex.get(k);
      if (!old) {
        const { error } = await db.from("lexicon").insert(row);
        if (error) fail(`lexicon "${row.term}"`, error.message);
        else t("lexicon").created++;
      } else if (["kind", "notes", "script", "body"].every((c) => same(old[c] ?? null, row[c as keyof typeof row] ?? null))) {
        t("lexicon").unchanged++;
      } else {
        const { error } = await db.from("lexicon").update(row).eq("id", old.id as string);
        if (error) fail(`lexicon "${row.term}"`, error.message);
        else t("lexicon").updated++;
      }
    });

    // Cards (always through save_card, so history and audit are written)
    const fileIds = new Set(pack.cards.map((c) => c.id));
    for (const type of CARD_TYPE_KEYS) {
      const label = CARD_TYPES[type].label;
      const rows = await all(db, CARD_TYPES[type].table, "id, slug, status, version, body");
      const existing = new Map(rows.map((r) => [String(r.slug), r]));
      report.notInFiles += rows.filter((r) => !fileIds.has(String(r.slug)) && r.status !== "archived").length;
      await inBatches(
        pack.cards.filter((c) => c.type === type),
        8,
        async (card) => {
          const old = existing.get(card.id);
          const plan = planCardSeed(
            old ? { id: String(old.id), status: old.status as CardStatus, version: Number(old.version), body: old.body } : null,
            card.body,
          );
          if (plan.action === "skip") {
            if (plan.reason === "unchanged") t(label).unchanged++;
            else {
              t(label).skipped++;
              report.skipped.push({ what: `${label} ${card.id}`, reason: plan.reason });
            }
            return;
          }
          const { error } = await db.rpc("save_card", {
            p_card_type: type as CardType,
            p_region_code: card.region_code,
            p_slug: card.id,
            p_body: card.body,
            p_diff: plan.diff,
            p_note: note,
            p_id: plan.action === "update" ? plan.id : null,
            p_expected_version: plan.action === "update" ? plan.version : null,
          });
          if (error) fail(`${label} ${card.id}`, error.message);
          else t(label)[plan.action === "create" ? "created" : "updated"]++;
        },
      );
    }

    await db.from("audit_log").insert({
      actor_id: opts.actor?.id ?? null,
      actor_email: opts.actor?.email ?? null,
      action: "content.import",
      entity_type: "content",
      entity_id: "content/",
      details: { tallies: report.tallies, skipped: report.skipped.length, failed: report.failed.length },
    });
  } catch (err) {
    fail("import", (err as Error).message);
  }

  report.ok = report.failed.length === 0;
  return report;
}
