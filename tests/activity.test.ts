import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { cardIds, howAnswered, indiaTime, one, since } from "@/lib/admin/activity";
import { clientIp } from "@/lib/db/client-ip";
import { asActor, createTestDb } from "./helpers/test-db";

describe("admin questions page helpers", () => {
  const base = { ladder_level: "L4", escalated: false, sources: [], trace: {} };
  it("names how a question was answered", () => {
    expect(howAnswered({ ...base, escalated: true, ladder_level: "L8" })).toBe("not_sure");
    expect(howAnswered({ ...base, ladder_level: "L6", trace: { rule: "ai_general_advice" }, sources: [{ card_type: "ai", card_id: "AI-GENERAL" }] })).toBe("ai");
    expect(howAnswered({ ...base, sources: [{ card_type: "disease", card_id: "KA-D-1" }] })).toBe("card");
    expect(howAnswered({ ...base, ladder_level: "L1", trace: { rule: "price_not_available" } })).toBe("rule");
    expect(howAnswered({ ...base, ladder_level: "L5" })).toBe("menu");
  });
  it("lists card ids without the AI pseudo-card", () => {
    expect(cardIds([{ card_type: "ai", card_id: "AI-GENERAL" }, { card_type: "faq", card_id: "F1" }, { card_type: "faq", card_id: "F1" }])).toEqual(["F1"]);
    expect(cardIds(null)).toEqual([]);
  });
  it("shows India time and finds the start of today in India", () => {
    expect(indiaTime("2026-12-06T20:00:00Z")).toMatch(/7 Dec/);
    expect(since("today", new Date("2026-12-06T20:00:00Z"))?.toISOString()).toBe("2026-12-06T18:30:00.000Z");
    expect(since("7d", new Date("2026-12-08T00:00:00Z"))?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(since("all")).toBeNull();
  });
  it("unwraps one-to-one embeds", () => {
    expect(one([{ ip: "1.2.3.4" }])).toEqual({ ip: "1.2.3.4" });
    expect(one({ ip: "1.2.3.4" })).toEqual({ ip: "1.2.3.4" });
    expect(one(null)).toBeNull();
  });
});

describe("clientIp", () => {
  it("takes the first forwarded address", () => {
    expect(clientIp(new Headers({ "x-forwarded-for": "49.37.1.2, 10.0.0.1" }))).toBe("49.37.1.2");
    expect(clientIp(new Headers({ "x-real-ip": "2401:4900::1" }))).toBe("2401:4900::1");
  });
  it("ignores missing or fake values", () => {
    expect(clientIp(new Headers())).toBeNull();
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip; drop table" }))).toBeNull();
  });
});

describe("request_ips table (IPs kept 7 days)", () => {
  let db: PGlite;
  beforeAll(async () => {
    db = await createTestDb();
    await db.exec(`
      insert into public.sessions (id, session_hash) values ('00000000-0000-0000-0000-000000000001', 'h1');
      insert into public.messages (id, session_id, role, text) values
        ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-000000000001', 'farmer', 'new'),
        ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-000000000001', 'farmer', 'old');
      insert into public.request_ips (message_id, ip) values ('00000000-0000-0000-0000-0000000000f1', '49.37.1.2');
      insert into public.request_ips (message_id, ip, delete_after) values ('00000000-0000-0000-0000-0000000000f2', '49.37.9.9', now() - interval '1 minute');
    `);
  }, 60_000);

  it("admins see only IPs that are not yet due for deletion", async () => {
    const rows = await asActor(db, { role: "authenticated", admin: true }, () => db.query<{ ip: string }>("select host(ip) ip from public.request_ips"));
    expect(rows.rows.map((r) => r.ip)).toEqual(["49.37.1.2"]);
  });

  it("visitors and non-admins see nothing and cannot write", async () => {
    const user = await asActor(db, { role: "authenticated", admin: false }, () => db.query("select * from public.request_ips"));
    expect(user.rows).toHaveLength(0);
    await expect(asActor(db, { role: "anon" }, () => db.query("select * from public.request_ips"))).rejects.toThrow();
    await expect(
      asActor(db, { role: "authenticated", admin: true }, () => db.query("delete from public.request_ips")),
    ).resolves.toMatchObject({ affectedRows: 0 });
  });

  it("purge_expired_ips wipes old IPs and only the server may run it", async () => {
    await expect(asActor(db, { role: "authenticated", admin: true }, () => db.query("select public.purge_expired_ips()"))).rejects.toThrow();
    const r = await asActor(db, { role: "service_role" }, () => db.query<{ n: number }>("select public.purge_expired_ips() n"));
    expect(r.rows[0].n).toBe(1);
    const left = await db.query<{ ip: string }>("select host(ip) ip from public.request_ips");
    expect(left.rows.map((x) => x.ip)).toEqual(["49.37.1.2"]);
  });

  it("deleting the conversation deletes the IP", async () => {
    await db.exec("delete from public.sessions where id = '00000000-0000-0000-0000-000000000001'");
    const left = await db.query("select * from public.request_ips");
    expect(left.rows).toHaveLength(0);
  });
});
