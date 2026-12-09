import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { makeTicket, normaliseTicket, TICKET_RE } from "@/lib/complaints/ticket";
import { asActor, createTestDb } from "./helpers/test-db";

vi.mock("server-only", () => ({}));
const { complaintStatus, createComplaint } = await import("@/lib/db/complaints");

describe("complaint numbers", () => {
  it("look like RM-<year>-<six digits>", () => {
    expect(makeTicket(2026, () => 0)).toBe("RM-2026-100000");
    expect(makeTicket(2026, () => 0.999999)).toBe("RM-2026-999999");
    for (let i = 0; i < 50; i++) expect(makeTicket(2026, Math.random)).toMatch(TICKET_RE);
  });
  it("are cleaned up when a farmer types them loosely", () => {
    expect(normaliseTicket("rm-2026-458712")).toBe("RM-2026-458712");
    expect(normaliseTicket(" RM 2026 458 712 ")).toBe("RM-2026-458712");
    expect(normaliseTicket("೨೦೨೬೪೫೮೭೧೨")).toBe("RM-2026-458712");
  });
  it("reject anything that cannot be a number", () => {
    expect(normaliseTicket("")).toBeNull();
    expect(normaliseTicket("RM-2026-45")).toBeNull();
    expect(normaliseTicket("'; drop table complaints; --")).toBeNull();
  });
});

/** A small stand-in for the Supabase client: just what lib/db/complaints.ts calls. */
function stubDb(handlers: { insert?: (row: Record<string, unknown>) => { code: string; message: string } | null; row?: unknown }) {
  return {
    from: () => ({
      insert: async (row: Record<string, unknown>) => ({ error: handlers.insert?.(row) ?? null }),
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: handlers.row ?? null, error: null }) }) }),
    }),
  } as unknown as SupabaseClient;
}

describe("saving and reading complaints", () => {
  const input = { sessionId: "s", category: "crop" as const, description: "Leaves turning yellow", language: "kn", inputMode: "text" as const };

  it("tries a new number when one is already taken", async () => {
    const tried: string[] = [];
    const db = stubDb({ insert: (row) => (tried.push(String(row.ticket)), tried.length < 3 ? { code: "23505", message: "duplicate" } : null) });
    const ticket = await createComplaint(db, input, new Date("2026-12-09T10:00:00Z"));
    expect(tried).toHaveLength(3);
    expect(ticket).toBe(tried[2]);
    expect(ticket).toMatch(/^RM-2026-\d{6}$/);
  });

  it("stops on any other database error", async () => {
    const db = stubDb({ insert: () => ({ code: "23514", message: "check failed" }) });
    await expect(createComplaint(db, input)).rejects.toThrow(/check failed/);
  });

  it("shows status and timeline in date order, never the description", async () => {
    const db = stubDb({
      row: {
        ticket: "RM-2026-458712",
        category: "crop",
        status: "in_review",
        created_at: "2026-12-08T04:45:00Z",
        reply: null,
        description: "should not be passed on",
        complaint_events: [
          { status: "in_review", created_at: "2026-12-08T09:00:00Z" },
          { status: "received", created_at: "2026-12-08T04:45:00Z" },
        ],
      },
    });
    const view = await complaintStatus(db, "RM-2026-458712");
    expect(view?.events.map((e) => e.status)).toEqual(["received", "in_review"]);
    expect(view).not.toHaveProperty("description");
    expect(await complaintStatus(stubDb({}), "RM-2026-000000")).toBeNull();
  });
});

describe("complaints tables", () => {
  let db: PGlite;
  const S = "00000000-0000-0000-0000-000000000001";
  beforeAll(async () => {
    db = await createTestDb();
    await db.exec(`
      insert into public.sessions (id, session_hash) values ('${S}', 'h1');
      insert into public.complaints (id, ticket, session_id, category, description)
        values ('00000000-0000-0000-0000-0000000000c1', 'RM-2026-458712', '${S}', 'crop', 'Paddy leaves are yellow');
    `);
  }, 60_000);

  it("write the first timeline step by themselves", async () => {
    const r = await db.query<{ status: string }>("select status from public.complaint_events");
    expect(r.rows.map((x) => x.status)).toEqual(["received"]);
  });

  it("refuse bad numbers, categories and empty descriptions", async () => {
    const bad = (ticket: string, category: string, description: string) =>
      db.query("insert into public.complaints (ticket, session_id, category, description) values ($1, $2, $3, $4)", [ticket, S, category, description]);
    await expect(bad("RM-26-1", "crop", "x")).rejects.toThrow();
    await expect(bad("RM-2026-111111", "politics", "x")).rejects.toThrow();
    await expect(bad("RM-2026-222222", "crop", "")).rejects.toThrow();
  });

  it("let admins change the status, which adds a dated step", async () => {
    await asActor(db, { role: "authenticated", admin: true }, () =>
      db.query("update public.complaints set status = 'in_review', reply = 'We are checking' where ticket = 'RM-2026-458712'"),
    );
    await asActor(db, { role: "authenticated", admin: true }, () =>
      db.query("update public.complaints set staff_note = 'called KVK' where ticket = 'RM-2026-458712'"),
    );
    const r = await db.query<{ status: string }>("select status from public.complaint_events order by id");
    expect(r.rows.map((x) => x.status)).toEqual(["received", "in_review"]);
  });

  it("hide complaints from visitors and non-admins", async () => {
    await expect(asActor(db, { role: "anon" }, () => db.query("select * from public.complaints"))).rejects.toThrow();
    const user = await asActor(db, { role: "authenticated", admin: false }, () => db.query("select * from public.complaints"));
    expect(user.rows).toHaveLength(0);
    const upd = await asActor(db, { role: "authenticated", admin: false }, () => db.query("update public.complaints set status = 'closed'"));
    expect(upd.affectedRows).toBe(0);
    await expect(
      asActor(db, { role: "authenticated", admin: true }, () => db.query("insert into public.complaint_events (complaint_id, status) values ('00000000-0000-0000-0000-0000000000c1', 'resolved')")),
    ).rejects.toThrow();
  });

  it("are deleted with the farmer's data (Delete my data)", async () => {
    await db.query("delete from public.sessions where id = $1", [S]);
    const c = await db.query("select * from public.complaints");
    const e = await db.query("select * from public.complaint_events");
    expect(c.rows).toHaveLength(0);
    expect(e.rows).toHaveLength(0);
  });
});
