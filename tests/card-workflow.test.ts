/**
 * The database's own safety locks: cards can only be changed through
 * save_card / set_card_status, and a card can only be published when every
 * check passes (safety rules 1-6). Runs against the real migrations, with the
 * real research content imported first.
 */
import path from "node:path";
import type { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";
import { loadContent } from "@/lib/db/content";
import { importContent } from "@/lib/db/import";
import { fakeSupabase } from "./helpers/fake-supabase";
import { asActor, createTestDb } from "./helpers/test-db";

const pack = loadContent(path.resolve(import.meta.dirname, "../content"));
const admin = { role: "authenticated", admin: true, email: "admin@example.com" } as const;
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests edit card bodies freely
type Body = Record<string, any>;

let db: PGlite;
type Saved = { id: string; version: number; status: string };
const asAdmin = <T>(fn: () => Promise<T>) => asActor(db, admin, fn);

async function save(
  type: string,
  slug: string,
  body: unknown,
  opts: { id?: string; expected?: number; region?: string | null } = {},
): Promise<Saved> {
  const res = await asAdmin(() =>
    db.query<{ r: Saved }>("select public.save_card($1, $2, $3, $4::jsonb, '[]'::jsonb, 'test', $5, $6) as r", [
      type,
      opts.region === undefined ? "ka" : opts.region,
      slug,
      JSON.stringify(body),
      opts.id ?? null,
      opts.expected ?? null,
    ]),
  );
  return res.rows[0].r;
}

async function setStatus(type: string, id: string, status: string, reviewer: string | null = null) {
  const res = await asAdmin(() =>
    db.query<{ r: Saved }>(
      "select public.set_card_status($1, $2, $3::public.card_status, $4, current_date, current_date + 365) as r",
      [type, id, status, reviewer],
    ),
  );
  return res.rows[0].r;
}

/** Save, mark reviewed, then try to publish. */
async function tryPublish(type: string, slug: string, body: unknown, region: string | null = "ka") {
  const r = await save(type, slug, body, { region });
  await setStatus(type, r.id, "reviewed", "Dr. Test");
  return setStatus(type, r.id, "published");
}

const sql = (text: string, params: unknown[] = []) => asAdmin(() => db.query(text, params));

/** Test card IDs the approved tricyclazole entry covers (approval is per exact crop + card). */
const APPROVED_FOR = ["GOOD", "EDITED", "STEPS", "SHARED-GOOD", "REGIONAL-BAN", "WITHDRAWN", "FAQ-SOURCE", "LABEL", "DO-NOT"];

/** The research card for paddy blast, completed the way a reviewer would. */
function verifiedBlast(): Body {
  const b = structuredClone(pack.cards.find((c) => c.id === "PADDY-BLAST")!.body) as Body;
  b.native_review = [{ language: "kn", status: "reviewed" }];
  b.etl = null;
  b.cause.text = { ...b.cause.text, kn: "ಶಿಲೀಂಧ್ರ ರೋಗ." }; // the reviewer adds the missing Kannada
  b.ipm.chemical = [{ ...b.ipm.chemical[0], cibrc_label_verified: true, pop_match_verified: true }];
  return b;
}

beforeAll(async () => {
  db = await createTestDb();
  const report = await asAdmin(() => importContent(fakeSupabase(db), pack));
  expect(report.failed).toEqual([]);
  // A person checks tricyclazole against the official list and approves it for paddy blast.
  const entry = pack.registry.find((e) => e.registry_id === "reg_tricyclazole")!;
  await sql("update public.pesticide_registry set status = 'approved', body = $1::jsonb where ref = 'reg_tricyclazole'", [
    JSON.stringify({
      ...entry,
      status: "approved",
      verified: true,
      cibrc_checked_on: "2026-12-01",
      approved_uses: APPROVED_FOR.map((card_id) => ({ crop_id: "paddy", card_id })),
    }),
  ]);
}, 120_000);

describe("save_card", () => {
  it("creates a draft at version 1 with a history row and an audit row", async () => {
    const r = await save("disease", "NEW-CARD", verifiedBlast());
    expect(r).toMatchObject({ version: 1, status: "draft" });
    const v = await sql("select version, status, note, changed_by_email from public.card_versions where card_id = $1", [r.id]);
    expect(v.rows).toEqual([{ version: 1, status: "draft", note: "test", changed_by_email: "admin@example.com" }]);
    const a = await sql("select action from public.audit_log where entity_id = $1", [r.id]);
    expect(a.rows).toEqual([{ action: "card.create" }]);
  });

  it("bumps the version on every save and rejects stale saves", async () => {
    const r = await save("disease", "STALE", verifiedBlast());
    expect((await save("disease", "STALE", verifiedBlast(), { id: r.id, expected: 1 })).version).toBe(2);
    await expect(save("disease", "STALE", verifiedBlast(), { id: r.id, expected: 1 })).rejects.toThrow(/changed by someone else/);
  });

  it("does not allow the same card ID twice", async () => {
    await expect(save("disease", "PADDY-BLAST", verifiedBlast(), { region: null })).rejects.toThrow(/duplicate|unique/);
  });

  it("refuses non-admins and visitors", async () => {
    await expect(
      asActor(db, { role: "authenticated", admin: false }, () => db.query("select public.save_card('disease', 'ka', 'X-CARD', '{}'::jsonb)")),
    ).rejects.toThrow(/Only admins/);
    await expect(
      asActor(db, { role: "anon" }, () => db.query("select public.save_card('disease', 'ka', 'Y-CARD', '{}'::jsonb)")),
    ).rejects.toThrow(/permission denied/);
  });
});

describe("imported research", () => {
  it("arrives as drafts, with shared cards stored without a region", async () => {
    const res = await sql(`select status, count(*)::int as n, count(*) filter (where region_code is null)::int as shared
                             from public.disease_cards where slug ~ '^[A-Z]' and slug not in ('NEW-CARD', 'STALE') group by status`);
    expect(res.rows).toEqual([{ status: "draft", n: 69, shared: 69 }]);
  });

  it("cannot be published as it is", async () => {
    const card = await sql("select id from public.disease_cards where slug = 'PADDY-BLAST'");
    const id = (card.rows[0] as { id: string }).id;
    await setStatus("disease", id, "reviewed", "Dr. Test");
    await expect(setStatus("disease", id, "published")).rejects.toThrow(
      /Cannot publish yet: .*native speaker has not yet checked the kn text.*chemical blocked/,
    );
  });
});

describe("workflow", () => {
  it("requires a reviewer name to mark reviewed", async () => {
    const r = await save("disease", "NEEDS-REVIEWER", verifiedBlast());
    await expect(setStatus("disease", r.id, "reviewed", "   ")).rejects.toThrow(/Reviewer name is required/);
  });

  it("does not allow skipping review (draft -> published)", async () => {
    const r = await save("disease", "NO-SKIP", verifiedBlast());
    await expect(setStatus("disease", r.id, "published")).rejects.toThrow(/cannot be moved to published/);
  });

  it("publishes a fully checked card, recording every step", async () => {
    const r = await save("disease", "STEPS", verifiedBlast());
    expect(await setStatus("disease", r.id, "reviewed", "Dr. Test")).toMatchObject({ status: "reviewed", version: 2 });
    expect(await setStatus("disease", r.id, "published")).toMatchObject({ status: "published", version: 3 });
    const row = await sql("select reviewer, published_at is not null as p from public.disease_cards where id = $1", [r.id]);
    expect(row.rows[0]).toEqual({ reviewer: "Dr. Test", p: true });
    const audit = await sql("select action, details->>'to' as to from public.audit_log where entity_id = $1 order by id", [r.id]);
    expect(audit.rows).toEqual([
      { action: "card.create", to: null },
      { action: "card.status", to: "reviewed" },
      { action: "card.status", to: "published" },
    ]);
  });

  it("moves a published card back to draft when its content is edited", async () => {
    await tryPublish("disease", "EDITED", verifiedBlast());
    const row = await sql("select id from public.disease_cards where slug = 'EDITED'");
    const edited = await save("disease", "EDITED", verifiedBlast(), { id: (row.rows[0] as { id: string }).id });
    expect(edited.status).toBe("draft");
  });
});

describe("publish locks (safety rules)", () => {
  it("allow a fully checked card", async () => {
    await expect(tryPublish("disease", "GOOD", verifiedBlast())).resolves.toMatchObject({ status: "published" });
  });

  it("block a SAMPLE card", async () => {
    await expect(tryPublish("disease", "SAMPLE-CARD", { ...verifiedBlast(), notice: "SAMPLE — NOT VERIFIED" })).rejects.toThrow(/SAMPLE/);
  });

  it("block TODO placeholders and outline-only cards", async () => {
    await expect(tryPublish("disease", "HAS-TODO", { ...verifiedBlast(), notes: "TODO check dose" })).rejects.toThrow(/TODO/);
    await expect(tryPublish("disease", "STUB", { ...verifiedBlast(), content_depth: "stub" })).rejects.toThrow(/outline/);
  });

  it("block missing translations and unchecked Kannada", async () => {
    const b = verifiedBlast();
    delete b.symptoms[0].kn;
    await expect(tryPublish("disease", "NO-KN", b)).rejects.toThrow(/missing a translation/);
    await expect(tryPublish("disease", "NOT-NATIVE", { ...verifiedBlast(), native_review: [] })).rejects.toThrow(/native speaker/);
  });

  it("block practices still waiting for a Package of Practices check", async () => {
    const b = verifiedBlast();
    b.ipm.cultural[0].needs_pop_check = true;
    await expect(tryPublish("disease", "POP-CHECK", b)).rejects.toThrow(/Package of Practices/);
  });

  it("block a chemical whose registry entry still needs verification", async () => {
    const b = verifiedBlast();
    b.ipm.chemical = [{ ...(pack.cards.find((c) => c.id === "PADDY-BLAST")!.body as Body).ipm.chemical[2], cibrc_label_verified: true, pop_match_verified: true }];
    await expect(tryPublish("disease", "UNVERIFIED-CHEM", b)).rejects.toThrow(/reg_carbendazim" is needs_verification, not approved/);
  });

  it("block an approval that is not for this exact card", async () => {
    await expect(tryPublish("disease", "OTHER-CARD", verifiedBlast())).rejects.toThrow(/not approved for this exact crop/);
  });

  it("block a chemical not yet checked against the label", async () => {
    const b = verifiedBlast();
    b.ipm.chemical[0].cibrc_label_verified = false;
    await expect(tryPublish("disease", "LABEL", b)).rejects.toThrow(/CIB&RC label/);
  });

  it("block a chemical on the card's never-recommend list", async () => {
    await expect(tryPublish("disease", "DO-NOT", { ...verifiedBlast(), do_not: ["tricyclazole"] })).rejects.toThrow(/never recommend/);
  });

  it("block a banned ingredient even when another entry approves it", async () => {
    await sql(`insert into public.pesticide_registry (ref, active_ingredient, status, body)
               values ('test_ban', 'tricyclazole', 'banned', '{"scope":"all"}')`);
    try {
      await expect(tryPublish("disease", "BANNED", verifiedBlast())).rejects.toThrow(/is banned \(registry entry "test_ban"\)/);
    } finally {
      await sql("delete from public.pesticide_registry where ref = 'test_ban'");
    }
  });

  it("apply a regional ban to that region's cards and to shared cards, not to other regions", async () => {
    await sql(`insert into public.pesticide_registry (ref, active_ingredient, status, region_code, body)
               values ('test_mh_ban', 'tricyclazole', 'banned', 'mh', '{"scope":"all"}')`);
    try {
      await expect(tryPublish("disease", "REGIONAL-BAN", verifiedBlast())).resolves.toMatchObject({ status: "published" });
      await expect(tryPublish("disease", "SHARED-BAN", verifiedBlast(), null)).rejects.toThrow(/test_mh_ban/);
    } finally {
      await sql("delete from public.pesticide_registry where ref = 'test_mh_ban'");
    }
  });

  it("let a crop-use withdrawal block only the listed crops", async () => {
    await sql(`insert into public.pesticide_registry (ref, active_ingredient, status, body) values
               ('test_withdrawn', 'tricyclazole', 'restricted', '{"scope":"crop_uses_withdrawn","crops_withdrawn":["chilli"]}')`);
    try {
      await expect(tryPublish("disease", "WITHDRAWN", verifiedBlast())).resolves.toMatchObject({ status: "published" });
      await sql(`update public.pesticide_registry set body = '{"scope":"crop_uses_withdrawn","crops_withdrawn":["raw-eaten vegetables"]}'
                  where ref = 'test_withdrawn'`);
      await expect(tryPublish("disease", "UNREADABLE-LIST", verifiedBlast())).rejects.toThrow(/is restricted/);
    } finally {
      await sql("delete from public.pesticide_registry where ref = 'test_withdrawn'");
    }
  });

  it("refuse an approved registry row that no person has checked", async () => {
    await expect(
      sql(`insert into public.pesticide_registry (ref, active_ingredient, status, body)
           values ('test_unchecked', 'mancozeb', 'approved', '{"verified": false}')`),
    ).rejects.toThrow(/approved_is_verified/);
  });

  it("block schemes with an uncertain status, low confidence or open conflicts", async () => {
    const problems = async (body: Body) =>
      (await sql("select public.card_publish_problems('scheme', 'X', $1::jsonb, 'ka') as p", [JSON.stringify(body)])).rows[0] as { p: string[] };
    const base = { native_review: [{ language: "kn", status: "reviewed" }], eligibility: [{ en: "x", kn: "x" }], conflicts: [] };
    expect((await problems(base)).p).toEqual([]);
    expect((await problems({ ...base, scheme_status: "uncertain" })).p).toEqual(["the scheme's status is uncertain"]);
    expect((await problems({ ...base, confidence: "low" })).p).toEqual(["the sources are low-confidence"]);
    expect((await problems({ ...base, conflicts: [{ field: "amount", note: "x" }] })).p).toEqual(["a conflict between sources is not resolved"]);
    expect((await problems({ ...base, eligibility: [] })).p).toEqual(['"who can apply" is empty']);
  });

  it("only let an FAQ through once the card it relies on is published", async () => {
    const faq = {
      intent: "disease_pest",
      question: { en: "What is blast?", kn: "ಬೆಂಕಿ ರೋಗ ಏನು?" },
      paraphrases: [],
      answer: { en: "A fungal disease of paddy.", kn: "ಭತ್ತದ ಶಿಲೀಂಧ್ರ ರೋಗ." },
      card_ids: ["FAQ-SOURCE"],
      sources: [],
      native_review: [{ language: "kn", status: "reviewed" }],
    };
    const source = await save("disease", "FAQ-SOURCE", verifiedBlast());
    await expect(tryPublish("faq", "FAQ-BLAST", faq)).rejects.toThrow(/linked card FAQ-SOURCE is draft/);
    await setStatus("disease", source.id, "reviewed", "Dr. Test");
    await setStatus("disease", source.id, "published");
    await expect(tryPublish("faq", "FAQ-BLAST-2", faq)).resolves.toMatchObject({ status: "published" });
    await expect(tryPublish("faq", "FAQ-NO-SOURCE", { ...faq, card_ids: [] })).rejects.toThrow(/not linked to any source/);
  });
});

describe("history and audit cannot be bypassed", () => {
  it("rejects an admin changing a card table directly", async () => {
    await expect(sql("update public.disease_cards set body = '{}'::jsonb")).rejects.toThrow(/save_card or set_card_status/);
    await expect(
      sql("insert into public.scheme_cards (region_code, slug, body) values ('ka', 'SNEAKY', '{}'::jsonb)"),
    ).rejects.toThrow(/save_card or set_card_status/);
  });

  it("writes an audit row for every registry and lexicon change, with before/after", async () => {
    await sql("insert into public.lexicon (region_code, language, term, canonical, kind) values ('ka', 'kn', 'test-word', 'sorghum', 'crop')");
    await sql("update public.lexicon set notes = 'checked' where term = 'test-word'");
    await sql("delete from public.lexicon where term = 'test-word'");
    const res = await sql(
      "select action, actor_email as email from public.audit_log where entity_type = 'lexicon' and details::text like '%test-word%' order by id",
    );
    expect(res.rows).toEqual([
      { action: "insert", email: "admin@example.com" },
      { action: "update", email: "admin@example.com" },
      { action: "delete", email: "admin@example.com" },
    ]);
  });
});
