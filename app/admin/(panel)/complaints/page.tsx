import Link from "next/link";
import { indiaTime } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/db/admin-auth";
import { updateComplaint } from "./actions";

const STATUS: Record<string, { label: string; color: string }> = {
  received: { label: "Received", color: "bg-red-100 text-red-900" },
  in_review: { label: "Being checked", color: "bg-amber-100 text-amber-900" },
  resolved: { label: "Solved", color: "bg-green-100 text-green-900" },
  closed: { label: "Closed", color: "bg-stone-200 text-stone-800" },
};

const CATEGORY: Record<string, string> = {
  crop: "Crop problem",
  scheme: "Scheme",
  market: "Market price",
  weather: "Weather / damage",
  other: "Other",
};

type Row = {
  id: string;
  ticket: string;
  created_at: string;
  updated_at: string;
  category: string;
  description: string;
  language: string;
  input_mode: string;
  status: string;
  reply: string | null;
  staff_note: string | null;
};

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Problems farmers registered. Each has a number the farmer uses to check its status. */
export default async function ComplaintsPage({ searchParams }: PageProps<"/admin/complaints">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const show = pick(sp.show) || "todo";
  const find = pick(sp.ticket).trim().toUpperCase();

  let q = supabase
    .from("complaints")
    .select("id, ticket, created_at, updated_at, category, description, language, input_mode, status, reply, staff_note")
    .order("created_at", { ascending: false })
    .limit(300);
  if (find) q = q.ilike("ticket", `%${find.replace(/[^A-Z0-9-]/g, "")}%`);
  else if (show === "todo") q = q.in("status", ["received", "in_review"]);
  else if (show === "done") q = q.in("status", ["resolved", "closed"]);
  const [{ data, error }, { count: openCount }] = await Promise.all([
    q,
    supabase.from("complaints").select("id", { count: "exact", head: true }).in("status", ["received", "in_review"]),
  ]);
  const rows = (data ?? []) as Row[];

  const tab = (key: string, label: string) => (
    <Link
      href={`/admin/complaints?show=${key}`}
      className={`rounded-xl px-4 py-2 font-semibold ${show === key && !find ? "bg-stone-800 text-white" : "bg-white hover:bg-stone-200"}`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <h1 className="text-3xl font-bold">Complaints</h1>
      <p className="max-w-4xl text-stone-700">
        Problems farmers registered in the app. The farmer keeps the number (for example RM-2026-458712) and sees the status, its dates and your{" "}
        <b>reply to the farmer</b>. They never see your <b>team note</b>. Farmers leave no phone number, so the reply is the only way to answer them.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {tab("todo", `To do (${openCount ?? 0})`)}
        {tab("done", "Solved / closed")}
        {tab("all", "All")}
        <form className="ml-auto flex gap-2">
          <input name="ticket" defaultValue={find} placeholder="Find number RM-…" className="h-11 rounded-xl border-2 border-stone-400 bg-white px-3" />
          <button className="rounded-xl bg-green-800 px-4 font-semibold text-white">Find</button>
        </form>
      </div>
      {error && <p className="rounded-xl bg-red-50 p-4 text-red-900">{error.message}</p>}
      {!error && rows.length === 0 && <p className="rounded-xl bg-white p-4">Nothing here.</p>}

      <div className="flex flex-col gap-3">
        {rows.map((r) => {
          const st = STATUS[r.status] ?? STATUS.received;
          return (
            <section key={r.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xl font-bold">{r.ticket}</span>
                <span className={`rounded-full px-3 py-1 text-sm font-bold ${st.color}`}>{st.label}</span>
                <span className="rounded-full bg-stone-100 px-3 py-1 text-sm font-semibold">{CATEGORY[r.category] ?? r.category}</span>
                <span className="text-base text-stone-600">
                  {indiaTime(r.created_at)} · {r.language === "kn" ? "Kannada" : "English"} · {r.input_mode === "voice" ? "spoken" : "typed"}
                </span>
              </div>
              <p className="whitespace-pre-line text-xl">“{r.description}”</p>
              <form action={updateComplaint} className="flex flex-col gap-3">
                <input type="hidden" name="id" value={r.id} />
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1 font-semibold">
                    Status
                    <select name="status" defaultValue={r.status} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
                      {Object.entries(STATUS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-64 flex-1 flex-col gap-1 font-semibold">
                    Reply to the farmer (they see this)
                    <input
                      name="reply"
                      defaultValue={r.reply ?? ""}
                      maxLength={1000}
                      placeholder="Short and simple. No names, phone numbers, chemicals or amounts."
                      className="h-12 rounded-xl border-2 border-stone-400 px-3"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex min-w-64 flex-1 flex-col gap-1 font-semibold">
                    Team note (only admins see this)
                    <input name="staff_note" defaultValue={r.staff_note ?? ""} maxLength={2000} className="h-12 rounded-xl border-2 border-stone-400 px-3" />
                  </label>
                  <button className="h-12 rounded-xl bg-green-800 px-5 font-semibold text-white">Save</button>
                </div>
              </form>
            </section>
          );
        })}
      </div>
    </>
  );
}
