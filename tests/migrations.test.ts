import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, createTestDb, migrationFiles } from "./helpers/test-db";

const EXPECTED_TABLES = [
  "regions", "crops", "lexicon", "disease_cards", "scheme_cards", "faq_items",
  "card_versions", "decision_trees", "pesticide_registry", "sessions", "consents",
  "messages", "answers", "feedback", "escalations", "tts_cache", "recordings", "request_ips",
  "complaints", "complaint_events",
  "audit_log", "chunks", "sources",
].sort();

let db: PGlite;

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    insert into public.regions (code, name, languages)
      values ('ka', '{"en":"Karnataka","kn":"ಕರ್ನಾಟಕ"}', '{en,kn}');
    insert into public.disease_cards (region_code, slug, body)
      values ('ka', 'rice-blast', '{"title":"x"}');
  `);
}, 60_000);

describe("migrations", () => {
  it("are named <timestamp>_<name>.sql so they run in order", () => {
    for (const f of migrationFiles()) expect(f).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
  });

  it("create exactly the expected tables", async () => {
    const res = await db.query<{ tablename: string }>(
      "select tablename from pg_tables where schemaname = 'public' order by 1",
    );
    expect(res.rows.map((r) => r.tablename)).toEqual(EXPECTED_TABLES);
  });

  it("turn on Row Level Security for every table", async () => {
    const res = await db.query<{ relname: string }>(`
      select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`);
    expect(res.rows).toEqual([]);
  });

  it("give every table at least one admin policy", async () => {
    const res = await db.query<{ tablename: string }>(
      "select distinct tablename from pg_policies where schemaname = 'public' order by 1",
    );
    expect(res.rows.map((r) => r.tablename)).toEqual(EXPECTED_TABLES);
  });

  it("give not-logged-in visitors (anon) no table permissions at all", async () => {
    const res = await db.query<{ table_name: string }>(`
      select distinct table_name from information_schema.role_table_grants
      where grantee = 'anon' and table_schema = 'public'`);
    expect(res.rows).toEqual([]);
    await expect(
      asActor(db, { role: "anon" }, () => db.query("select * from public.disease_cards")),
    ).rejects.toThrow(/permission denied/);
  });

  it("hide content from logged-in users who are not admins", async () => {
    const res = await asActor(db, { role: "authenticated", admin: false }, () =>
      db.query("select * from public.disease_cards"),
    );
    expect(res.rows).toEqual([]);
    await expect(
      asActor(db, { role: "authenticated", admin: false }, () =>
        db.query("insert into public.lexicon (region_code, language, term, canonical, kind) values ('ka','kn','x','y','pest')"),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("let admins read content", async () => {
    const res = await asActor(db, { role: "authenticated", admin: true }, () =>
      db.query("select slug from public.disease_cards"),
    );
    expect(res.rows).toEqual([{ slug: "rice-blast" }]);
  });

  it("never let admins delete cards (archive instead)", async () => {
    const res = await asActor(db, { role: "authenticated", admin: true }, () =>
      db.query("delete from public.disease_cards returning id"),
    );
    expect(res.rows).toEqual([]);
  });

  it("require reviewer and last_verified before a card is reviewed or published", async () => {
    await expect(
      db.query("update public.disease_cards set status = 'published' where slug = 'rice-blast'"),
    ).rejects.toThrow(/review_fields/);
    await expect(
      db.query("update public.disease_cards set status = 'reviewed', reviewer = '  ', last_verified = current_date where slug = 'rice-blast'"),
    ).rejects.toThrow(/review_fields/);
  });

  it("keep audit_log and card_versions append-only", async () => {
    await db.exec(`insert into public.audit_log (action, entity_type) values ('test', 'x');`);
    await expect(db.query("update public.audit_log set action = 'y'")).rejects.toThrow(/append-only/);
    await expect(db.query("delete from public.audit_log")).rejects.toThrow(/append-only/);
    await db.exec(`insert into public.card_versions (card_type, card_id, version, status, body)
      values ('disease', gen_random_uuid(), 1, 'draft', '{}');`);
    await expect(db.query("delete from public.card_versions")).rejects.toThrow(/append-only/);
  });

  it("only allow 'approved' pesticide rows that a person checked, with the exact crop + card", async () => {
    await expect(
      db.query(`insert into public.pesticide_registry (ref, active_ingredient, status, source_title, last_verified)
        values ('t-ref', 'tricyclazole', 'approved', 'CIB&RC', current_date)`),
    ).rejects.toThrow(/approved_is_verified/);
    await db.query(`insert into public.pesticide_registry (ref, active_ingredient, status, body)
      values ('t-ok', 'tricyclazole', 'approved',
              '{"verified": true, "cibrc_checked_on": "2026-12-01", "approved_uses": [{"crop_id": "paddy", "card_id": "PADDY-BLAST"}]}')`);
  });

  it("cap spoken answers at 400 characters", async () => {
    await db.exec(`insert into public.sessions (id, session_hash) values ('00000000-0000-0000-0000-000000000001', 'h1');`);
    await expect(
      db.query(`insert into public.answers (session_id, ladder_level, display_text, spoken_text)
        values ('00000000-0000-0000-0000-000000000001', 'L4', 'x', repeat('a', 401))`),
    ).rejects.toThrow(/spoken_text/);
  });

  it("delete everything about a session when the session is deleted (DPDP)", async () => {
    await db.exec(`
      insert into public.sessions (id, session_hash) values ('00000000-0000-0000-0000-000000000002', 'h2');
      insert into public.messages (session_id, role, text) values ('00000000-0000-0000-0000-000000000002', 'farmer', 'hi');
      insert into public.recordings (session_id, storage_path, duration_ms) values ('00000000-0000-0000-0000-000000000002', 'a.wav', 1000);
      delete from public.sessions where id = '00000000-0000-0000-0000-000000000002';`);
    const m = await db.query("select 1 from public.messages where session_id = '00000000-0000-0000-0000-000000000002'");
    const r = await db.query("select 1 from public.recordings where session_id = '00000000-0000-0000-0000-000000000002'");
    expect(m.rows.length + r.rows.length).toBe(0);
  });

  it("set recordings to be deleted after 90 days by default", async () => {
    await db.exec(`insert into public.recordings (session_id, storage_path, duration_ms)
      values ('00000000-0000-0000-0000-000000000001', 'b.wav', 2000);`);
    const res = await db.query<{ days: number }>(
      "select round(extract(epoch from delete_after - created_at) / 86400)::int as days from public.recordings where storage_path = 'b.wav'",
    );
    expect(res.rows[0].days).toBe(90);
  });

  it("make chunks searchable by keywords, fuzzy spelling and meaning", async () => {
    const id = "00000000-0000-0000-0000-0000000000c1";
    const vec = `[${Array.from({ length: 768 }, (_, i) => (i === 0 ? 1 : 0)).join(",")}]`;
    await db.query(
      `insert into public.chunks (card_type, card_id, card_version, region_code, section, language, text, embedding)
       values ('disease', $1, 1, 'ka', 'symptoms', 'en', 'Diamond shaped spots on rice leaves', $2)`,
      [id, vec],
    );
    const fts = await db.query("select 1 from public.chunks where tsv @@ plainto_tsquery('simple', 'rice spots')");
    expect(fts.rows.length).toBe(1);
    const fuzzy = await db.query("select 1 from public.chunks where extensions.similarity(text, 'diamnd shaped spots') > 0.3");
    expect(fuzzy.rows.length).toBe(1);
    const near = await db.query<{ card_id: string }>(
      "select card_id from public.chunks order by embedding operator(extensions.<=>) $1::extensions.vector limit 1",
      [vec],
    );
    expect(near.rows[0].card_id).toBe(id);
    const idx = await db.query<{ indexdef: string }>("select indexdef from pg_indexes where tablename = 'chunks'");
    const defs = idx.rows.map((r) => r.indexdef).join("\n");
    expect(defs).toMatch(/USING gin \(tsv\)/);
    expect(defs).toMatch(/gin_trgm_ops/);
    expect(defs).toMatch(/USING hnsw/);
  });
});
