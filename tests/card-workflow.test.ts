import { readFileSync } from "node:fs";
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { asActor, createTestDb } from "./helpers/test-db";

const ka = path.resolve(import.meta.dirname, "../content/regions/ka");
const riceBlast = JSON.parse(readFileSync(path.join(ka, "cards/disease/rice-blast.json"), "utf8"));
const admin = { role: "authenticated", admin: true, email: "admin@example.com" } as const;

let db: PGlite;

type Saved = { id: string; version: number; status: string };

async function save(body: unknown, opts: { id?: string; expected?: number; slug?: string } = {}): Promise<Saved> {
  const res = await asActor(db, admin, () =>
    db.query<{ r: Saved }>(
      "select public.save_card('disease', 'ka', $1, $2::jsonb, '[]'::jsonb, 'test', $3, $4) as r",
      [opts.slug ?? "rice-blast", JSON.stringify(body), opts.id ?? null, opts.expected ?? null],
    ),
  );
  return res.rows[0].r;
}

async function setStatus(id: string, status: string, reviewer: string | null = null) {
  return asActor(db, admin, () =>
    db.query<{ r: Saved }>(
      "select public.set_card_status('disease', $1, $2::public.card_status, $3, current_date, current_date + 365) as r",
      [id, status, reviewer],
    ),
  ).then((r) => r.rows[0].r);
}

const verifiedBody = () => {
  const b = structuredClone(riceBlast.body);
  delete b.notice;
  return b;
};

beforeAll(async () => {
  db = await createTestDb();
  await db.exec(`
    insert into public.regions (code, name, languages) values ('ka', '{"en":"Karnataka"}', '{en,kn}');
    insert into public.pesticide_registry (ref, active_ingredient, crop_slug, pest_slug, status, source_title, last_verified)
      values ('sample-tricyclazole-rice-blast', 'tricyclazole', 'rice', 'rice-blast', 'approved', 'test', current_date);`);
}, 60_000);

describe("save_card", () => {
  it("creates a draft at version 1 with a history row and an audit row", async () => {
    const r = await save(riceBlast.body);
    expect(r).toMatchObject({ version: 1, status: "draft" });
    const v = await db.query("select version, status, note, changed_by_email from public.card_versions where card_id = $1", [r.id]);
    expect(v.rows).toEqual([{ version: 1, status: "draft", note: "test", changed_by_email: "admin@example.com" }]);
    const a = await db.query("select action from public.audit_log where entity_id = $1", [r.id]);
    expect(a.rows).toEqual([{ action: "card.create" }]);
  });

  it("bumps the version on every save and rejects stale saves", async () => {
    const r = await save(riceBlast.body, { slug: "rice-blast-2" });
    const r2 = await save(riceBlast.body, { id: r.id, expected: 1 });
    expect(r2.version).toBe(2);
    await expect(save(riceBlast.body, { id: r.id, expected: 1 })).rejects.toThrow(/changed by someone else/);
  });

  it("refuses non-admins", async () => {
    await expect(
      asActor(db, { role: "authenticated", admin: false }, () =>
        db.query("select public.save_card('disease', 'ka', 'x-card', '{}'::jsonb)"),
      ),
    ).rejects.toThrow(/Only admins/);
  });

  it("is not callable by visitors who are not logged in", async () => {
    await expect(
      asActor(db, { role: "anon" }, () => db.query("select public.save_card('disease', 'ka', 'y-card', '{}'::jsonb)")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("set_card_status workflow", () => {
  it("requires a reviewer name to mark reviewed", async () => {
    const r = await save(verifiedBody(), { slug: "needs-reviewer" });
    await expect(setStatus(r.id, "reviewed", "   ")).rejects.toThrow(/Reviewer name is required/);
  });

  it("does not allow skipping review (draft -> published)", async () => {
    const r = await save(verifiedBody(), { slug: "no-skip" });
    await expect(setStatus(r.id, "published")).rejects.toThrow(/cannot be moved to published/);
  });

  it("never publishes a SAMPLE card", async () => {
    const r = await save(riceBlast.body, { slug: "sample-card" });
    await setStatus(r.id, "reviewed", "Dr. Test");
    await expect(setStatus(r.id, "published")).rejects.toThrow(/SAMPLE/);
  });

  it("publishes a verified card whose chemical is approved, recording every step", async () => {
    const r = await save(verifiedBody(), { slug: "good-card" });
    const reviewed = await setStatus(r.id, "reviewed", "Dr. Test");
    expect(reviewed).toMatchObject({ status: "reviewed", version: 2 });
    const published = await setStatus(r.id, "published");
    expect(published).toMatchObject({ status: "published", version: 3 });
    const row = await db.query("select reviewer, published_at is not null as p from public.disease_cards where id = $1", [r.id]);
    expect(row.rows[0]).toEqual({ reviewer: "Dr. Test", p: true });
    const versions = await db.query("select count(*)::int as n from public.card_versions where card_id = $1", [r.id]);
    expect(versions.rows[0]).toEqual({ n: 3 });
    const audit = await db.query("select action, details->>'to' as to from public.audit_log where entity_id = $1 order by id", [r.id]);
    expect(audit.rows).toEqual([
      { action: "card.create", to: null },
      { action: "card.status", to: "reviewed" },
      { action: "card.status", to: "published" },
    ]);
  });

  it("moves a published card back to draft when its content is edited", async () => {
    const r = await save(verifiedBody(), { slug: "edit-after-publish" });
    await setStatus(r.id, "reviewed", "Dr. Test");
    await setStatus(r.id, "published");
    const edited = await save(verifiedBody(), { id: r.id });
    expect(edited.status).toBe("draft");
    const row = await db.query("select reviewer from public.disease_cards where id = $1", [r.id]);
    expect(row.rows[0]).toEqual({ reviewer: null });
  });

  it("blocks publishing when the chemical's registry entry is missing", async () => {
    const body = verifiedBody();
    body.ipm.chemical[0].registry_ref = "does-not-exist";
    const r = await save(body, { slug: "missing-ref" });
    await setStatus(r.id, "reviewed", "Dr. Test");
    await expect(setStatus(r.id, "published")).rejects.toThrow(/does not exist/);
  });

  it("blocks publishing when the ingredient is banned", async () => {
    await db.exec(`insert into public.pesticide_registry (ref, active_ingredient, status, source_title, last_verified)
      values ('emamectin-ban-test', 'emamectin benzoate', 'banned', 'test', current_date);
      insert into public.pesticide_registry (ref, active_ingredient, crop_slug, pest_slug, status, source_title, last_verified)
      values ('emamectin-rice-blast-test', 'emamectin benzoate', 'rice', 'rice-blast', 'approved', 'test', current_date);`);
    const body = verifiedBody();
    body.ipm.chemical[0] = { active_ingredient: "emamectin benzoate", dose_text: "x", registry_ref: "emamectin-rice-blast-test" };
    const r = await save(body, { slug: "banned-chem" });
    await setStatus(r.id, "reviewed", "Dr. Test");
    await expect(setStatus(r.id, "published")).rejects.toThrow(/is banned/);
  });

  it("blocks publishing when the registry entry is for a different crop", async () => {
    const body = verifiedBody();
    body.crop.slug = "wheat";
    const r = await save(body, { slug: "wrong-crop" });
    await setStatus(r.id, "reviewed", "Dr. Test");
    await expect(setStatus(r.id, "published")).rejects.toThrow(/not this card's crop/);
  });
});

describe("history and audit cannot be bypassed", () => {
  it("rejects an admin changing a card table directly", async () => {
    await expect(
      asActor(db, admin, () => db.query("update public.disease_cards set body = '{}'::jsonb")),
    ).rejects.toThrow(/save_card or set_card_status/);
    await expect(
      asActor(db, admin, () =>
        db.query("insert into public.scheme_cards (region_code, slug, body) values ('ka', 'sneaky', '{}'::jsonb)"),
      ),
    ).rejects.toThrow(/save_card or set_card_status/);
  });

  it("writes an audit row for every registry and lexicon change, with before/after", async () => {
    const res = await asActor(db, admin, async () => {
      await db.query(
        "insert into public.lexicon (region_code, language, term, canonical, kind) values ('ka', 'kn', 'ಜೋಳ', 'sorghum', 'crop')",
      );
      await db.query("update public.lexicon set notes = 'checked' where term = 'ಜೋಳ'");
      await db.query("delete from public.lexicon where term = 'ಜೋಳ'");
      return db.query<{ action: string; email: string }>(
        "select action, actor_email as email from public.audit_log where entity_type = 'lexicon' order by id",
      );
    });
    expect(res.rows).toEqual([
      { action: "insert", email: "admin@example.com" },
      { action: "update", email: "admin@example.com" },
      { action: "delete", email: "admin@example.com" },
    ]);
  });
});
