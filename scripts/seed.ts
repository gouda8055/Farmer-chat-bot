/**
 * Seed: check every content file, then load it into Supabase as DRAFTS.
 * (The same as the "Import content" button in /admin, for people who use a terminal.)
 *
 *   npm run content:check   -> only check the files (no database needed)
 *   npm run seed            -> check, then load into the database in .env.local
 *
 * Safety: see lib/db/import.ts. If ANY file has an error, nothing is written.
 */
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { loadContent, readiness, type Problem } from "@/lib/db/content";
import { importContent } from "@/lib/db/import";
import { CARD_TYPES, CARD_TYPE_KEYS } from "@/lib/db/schemas";

const CONTENT_ROOT = path.resolve(process.cwd(), "content");
const checkOnly = process.argv.includes("--check");
const verbose = process.argv.includes("--verbose");

function show(kind: "ERROR" | "WARNING", problems: Problem[]) {
  for (const p of problems) {
    console.log(`  ${kind}  ${p.file}${p.path ? `  →  ${p.path}` : ""}\n          ${p.message}`);
  }
}

function fail(message: string): never {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

async function main() {
  console.log("Checking content files…");
  const pack = loadContent(CONTENT_ROOT);
  const cards = CARD_TYPE_KEYS.map((t) => `${pack.cards.filter((c) => c.type === t).length} ${CARD_TYPES[t].label.toLowerCase()}s`).join(", ");
  console.log(
    `Found ${pack.regions.length} regions, ${cards}, ${pack.registry.length} pesticide registry entries, ` +
      `${pack.crops.length} crops, ${pack.sources.length} sources, ${pack.lexicon.length} lexicon words, ${pack.gold.length} test questions.`,
  );
  show("ERROR", pack.errors);
  if (verbose) show("WARNING", pack.warnings);
  else if (pack.warnings.length) console.log(`  ${pack.warnings.length} warnings (mostly missing translations). Add --verbose to list them.`);
  if (pack.errors.length) fail("Fix the errors above. Nothing was written to the database.");
  const r = readiness(pack);
  console.log(`\n✓ All content files are valid. ${r.ready} of ${pack.cards.length} cards could be published today; the rest need review first.`);
  if (checkOnly) return;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) fail("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local to load content.");
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  console.log("\nLoading into Supabase as drafts…");
  const report = await importContent(db, pack, { note: "seed script" });
  for (const [what, t] of Object.entries(report.tallies)) {
    console.log(`  ${what}: ${t.created} new, ${t.updated} updated, ${t.unchanged} unchanged, ${t.skipped} skipped`);
  }
  for (const s of report.skipped) console.log(`  skip  ${s.what}: ${s.reason}`);
  for (const f of report.failed) console.log(`  FAILED  ${f.what}: ${f.message}`);
  if (!report.ok) fail("Some items could not be saved (see above).");
  console.log("\n✓ Done. Open /admin to review and publish.");
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
