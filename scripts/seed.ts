/**
 * Seed: check every content JSON file, then load it into Supabase as DRAFTS.
 *
 *   npm run content:check   -> only check the files (no database needed)
 *   npm run seed            -> check, then load into the database in .env.local
 *
 * Safety:
 *  - If ANY file has an error, nothing is written.
 *  - Cards are always loaded as draft. A card that is already reviewed or
 *    published in the database is never overwritten.
 */
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { loadAllContent, planCardSeed, type Problem, type RegionContent } from "@/lib/db/content";
import { CARD_TYPES } from "@/lib/db/schemas";

const CONTENT_ROOT = path.resolve(process.cwd(), "content");
const checkOnly = process.argv.includes("--check");

function show(kind: "ERROR" | "WARNING", problems: Problem[]) {
  for (const p of problems) {
    console.log(`  ${kind}  ${p.file}${p.path ? `  →  ${p.path}` : ""}\n          ${p.message}`);
  }
}

function report(regions: RegionContent[]): boolean {
  let ok = true;
  if (regions.length === 0) {
    console.log("No regions found in content/regions/.");
    return false;
  }
  for (const r of regions) {
    const counts = Object.keys(CARD_TYPES)
      .map((t) => `${r.cards.filter((c) => c.type === t).length} ${t}`)
      .join(", ");
    console.log(`\nRegion "${r.code}": ${counts}, ${r.registry.length} registry, ${r.lexicon.length} lexicon`);
    show("ERROR", r.errors);
    show("WARNING", r.warnings);
    if (r.errors.length) ok = false;
  }
  return ok;
}

function fail(message: string): never {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

async function loadRegion(db: SupabaseClient, r: RegionContent) {
  const region = r.region!;
  const must = <T>(res: { data: T; error: { message: string } | null }, what: string): T => {
    if (res.error) fail(`${what}: ${res.error.message}`);
    return res.data;
  };

  must(
    await db.from("regions").upsert({
      code: region.code,
      name: region.name,
      languages: region.languages.map((l) => l.code),
      config: region,
    }),
    "Saving region",
  );

  const crops = new Map<string, { names: unknown; aliases: unknown }>();
  for (const c of r.cards) if (c.type === "disease") crops.set(c.body.crop.slug, c.body.crop);
  if (crops.size) {
    must(
      await db.from("crops").upsert(
        [...crops].map(([slug, c]) => ({ region_code: r.code, slug, names: c.names, aliases: c.aliases })),
        { onConflict: "region_code,slug" },
      ),
      "Saving crops",
    );
  }

  if (r.registry.length) {
    must(
      await db.from("pesticide_registry").upsert(
        r.registry.map((e) => ({
          ref: e.ref,
          active_ingredient: e.active_ingredient,
          crop_slug: e.crop_slug,
          pest_slug: e.pest_slug,
          status: e.status,
          formulation: e.formulation ?? null,
          region_code: e.region_code,
          source_title: e.source.title,
          source_url: e.source.url ?? null,
          source_page: e.source.page ?? null,
          last_verified: e.last_verified,
          notes: e.notes ?? null,
        })),
        { onConflict: "ref" },
      ),
      "Saving pesticide registry",
    );
  }

  if (r.lexicon.length) {
    must(
      await db.from("lexicon").upsert(
        r.lexicon.map((e) => ({ ...e, notes: e.notes ?? null })),
        { onConflict: "region_code,language,term,canonical" },
      ),
      "Saving lexicon",
    );
  }

  const summary = { created: 0, updated: 0, skipped: 0 };
  for (const card of r.cards) {
    const table = CARD_TYPES[card.type].table;
    const existing = must(
      await db.from(table).select("id,status,version,body").eq("region_code", r.code).eq("slug", card.slug).maybeSingle(),
      `Reading ${card.file}`,
    );
    const plan = planCardSeed(existing, card.body);
    if (plan.action === "skip") {
      summary.skipped++;
      console.log(`  skip    ${card.type}/${card.slug}: ${plan.reason}`);
      continue;
    }
    must(
      await db.rpc("save_card", {
        p_card_type: card.type,
        p_region_code: r.code,
        p_slug: card.slug,
        p_body: card.body,
        p_diff: plan.diff,
        p_note: `seed from ${card.file}`,
        p_id: plan.action === "update" ? plan.id : null,
        p_expected_version: plan.action === "update" ? plan.version : null,
      }),
      `Saving ${card.file}`,
    );
    summary[plan.action === "create" ? "created" : "updated"]++;
    console.log(`  ${plan.action === "create" ? "create" : "update"}  ${card.type}/${card.slug} (draft)`);
  }

  must(
    await db.from("audit_log").insert({
      action: "seed.run",
      entity_type: "region",
      entity_id: r.code,
      details: { ...summary, registry: r.registry.length, lexicon: r.lexicon.length },
    }),
    "Writing audit log",
  );
  console.log(`  ✓ ${r.code}: ${summary.created} created, ${summary.updated} updated, ${summary.skipped} skipped`);
}

async function main() {
  console.log("Checking content files…");
  const regions = loadAllContent(CONTENT_ROOT);
  if (!report(regions)) fail("Fix the errors above. Nothing was written to the database.");
  console.log("\n✓ All content files are valid.");
  if (checkOnly) return;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local to load content.");
  }
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  console.log("\nLoading into Supabase as drafts…");
  for (const r of regions) await loadRegion(db, r);
  console.log("\n✓ Done. Open /admin to review and publish.");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
