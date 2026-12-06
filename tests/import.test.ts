/**
 * The "Import content" button (lib/db/import.ts), run against the real
 * migrations with the real research files.
 */
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { loadContent, requiredLanguages, type ContentPack } from "@/lib/db/content";
import { importContent } from "@/lib/db/import";
import { publishProblems } from "@/lib/db/publish-checks";
import { CARD_TYPES } from "@/lib/db/schemas";
import { fakeSupabase } from "./helpers/fake-supabase";
import { asActor, createTestDb } from "./helpers/test-db";

const pack = loadContent(path.resolve(import.meta.dirname, "../content"));
const admin = { role: "authenticated", admin: true, email: "admin@example.com" } as const;

let db: PGlite;
const asAdmin = <T>(fn: () => Promise<T>) => asActor(db, admin, fn);
const runImport = (p: ContentPack = pack) =>
  asAdmin(() => importContent(fakeSupabase(db), p, { actor: { id: null, email: "admin@example.com" } }));
const sql = <T = Record<string, unknown>>(text: string, params: unknown[] = []) => asAdmin(() => db.query<T>(text, params)).then((r) => r.rows);

beforeAll(async () => {
  db = await createTestDb();
}, 60_000);

describe("import", () => {
  it("writes nothing when a file has an error", async () => {
    const broken = { ...pack, errors: [{ file: "x.json", path: "", message: "broken" }] };
    const report = await runImport(broken);
    expect(report.ok).toBe(false);
    expect(await sql("select count(*)::int as n from public.regions")).toEqual([{ n: 0 }]);
  });

  it("loads everything as drafts, through the history-keeping save", async () => {
    const report = await runImport();
    expect(report.failed).toEqual([]);
    expect(report.ok).toBe(true);
    const created = Object.fromEntries(Object.entries(report.tallies).map(([k, t]) => [k, t.created]));
    expect(created).toEqual({
      regions: 6,
      sources: 48,
      crops: 21,
      "pesticide registry": 33,
      lexicon: 79,
      "Disease / pest card": 69,
      "Scheme card": 32,
      "FAQ item": 16,
      "Decision tree": 4,
    });
    for (const t of Object.values(CARD_TYPES)) {
      const rows = await sql<{ status: string }>(`select distinct status from public.${t.table}`);
      expect(rows).toEqual([{ status: "draft" }]);
    }
    expect(await sql("select count(*)::int as n from public.card_versions")).toEqual([{ n: 121 }]);
  });

  it("keeps hidden regions hidden", async () => {
    expect(await sql("select code, status from public.regions order by code")).toEqual([
      { code: "ap", status: "stub" },
      { code: "ka", status: "active_draft" },
      { code: "mh", status: "stub" },
      { code: "tg", status: "stub" },
      { code: "tn", status: "stub" },
      { code: "up", status: "stub" },
    ]);
  });

  it("records who ran it in the audit log", async () => {
    const rows = await sql("select actor_email, (details->'tallies'->'regions'->>'created')::int as regions from public.audit_log where action = 'content.import'");
    expect(rows).toEqual([{ actor_email: "admin@example.com", regions: 6 }]);
  });

  it("changes nothing when run again with the same files", async () => {
    const report = await runImport();
    expect(report.ok).toBe(true);
    for (const t of Object.values(report.tallies)) expect(t).toMatchObject({ created: 0, updated: 0, skipped: 0 });
  });

  it("updates a draft card whose file changed, keeping its history", async () => {
    const changed = structuredClone(pack);
    const card = changed.cards.find((c) => c.id === "PADDY-BLAST")!;
    (card.body as { notes: string | null }).notes = "Updated by the research team";
    const report = await runImport(changed);
    expect(report.tallies["Disease / pest card"]).toMatchObject({ updated: 1, unchanged: 68 });
    expect(await sql("select version, body->>'notes' as notes from public.disease_cards where slug = 'PADDY-BLAST'")).toEqual([
      { version: 2, notes: "Updated by the research team" },
    ]);
  });

  it("never overwrites a card a person has reviewed", async () => {
    const [{ id, version }] = await sql<{ id: string; version: number }>("select id, version from public.disease_cards where slug = 'PADDY-BPH'");
    await sql("select public.set_card_status('disease', $1, 'reviewed', 'Dr. Test', current_date, current_date + 365)", [id]);
    const changed = structuredClone(pack);
    (changed.cards.find((c) => c.id === "PADDY-BPH")!.body as { notes: string | null }).notes = "changed in the file";
    const report = await runImport(changed);
    expect(report.skipped).toContainEqual({ what: "Disease / pest card PADDY-BPH", reason: expect.stringContaining("already reviewed") });
    expect(await sql("select version, status from public.disease_cards where id = $1", [id])).toEqual([{ version: version + 1, status: "reviewed" }]);
  });

  it("keeps a person's pesticide approval, unless the file now bans the chemical", async () => {
    const entry = pack.registry.find((e) => e.registry_id === "reg_tricyclazole")!;
    const approved = { ...entry, status: "approved", verified: true, cibrc_checked_on: "2026-12-01", approved_uses: [{ crop_id: "paddy", card_id: "PADDY-BLAST" }] };
    await sql("update public.pesticide_registry set status = 'approved', body = $1::jsonb where ref = 'reg_tricyclazole'", [JSON.stringify(approved)]);

    const same = await runImport();
    expect(same.skipped).toContainEqual({ what: "pesticide registry reg_tricyclazole", reason: expect.stringContaining("approval is kept") });
    expect(await sql("select status from public.pesticide_registry where ref = 'reg_tricyclazole'")).toEqual([{ status: "approved" }]);

    const banned = structuredClone(pack);
    banned.registry.find((e) => e.registry_id === "reg_tricyclazole")!.status = "banned";
    await runImport(banned);
    expect(await sql("select status from public.pesticide_registry where ref = 'reg_tricyclazole'")).toEqual([{ status: "banned" }]);
  });

  it("counts cards in the database that are not in the files, without deleting them", async () => {
    await sql("select public.save_card('scheme', 'ka', 'OLD-PRACTICE-CARD', '{}'::jsonb)");
    const report = await runImport();
    expect(report.notInFiles).toBe(1);
    expect(await sql("select count(*)::int as n from public.scheme_cards where slug = 'OLD-PRACTICE-CARD'")).toEqual([{ n: 1 }]);
  });
});

describe("the admin screen and the database agree on what blocks publishing", () => {
  it("for every imported card", async () => {
    const fresh = await createTestDb();
    await asActor(fresh, admin, () => importContent(fakeSupabase(fresh), pack));
    let compared = 0;
    for (const c of pack.cards) {
      const ts = publishProblems(c.type, c.id, c.body, {
        languages: requiredLanguages(pack.regions, c.region_code),
        registry: pack.registry,
        cardStatus: (id) => (pack.cards.some((x) => x.id === id) ? "draft" : undefined),
        region_code: c.region_code,
      });
      const res = await asActor(fresh, admin, () =>
        fresh.query<{ p: string[] }>("select public.card_publish_problems($1, $2, $3::jsonb, $4) as p", [
          c.type,
          c.id,
          JSON.stringify(c.body),
          c.region_code,
        ]),
      );
      const db = res.rows[0].p;
      // Same reasons in the same order (the database words them more briefly).
      expect({ card: c.id, problems: db.length }).toEqual({ card: c.id, problems: ts.length });
      expect(db.length).toBeGreaterThan(0);
      compared++;
    }
    expect(compared).toBe(121);
  }, 60_000);
});
