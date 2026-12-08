import Link from "next/link";
import { indiaTime, one } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/db/admin-auth";
import { updateFollowUp } from "./actions";

const STATUS: Record<string, { label: string; color: string }> = {
  open: { label: "New", color: "bg-red-100 text-red-900" },
  in_progress: { label: "Being handled", color: "bg-amber-100 text-amber-900" },
  resolved: { label: "Solved", color: "bg-green-100 text-green-900" },
  closed: { label: "Closed", color: "bg-stone-200 text-stone-800" },
};

/** Plain-words reason for the hand-off. */
function reasonText(r: string): string {
  if (r === "no published card matches" || r === "nothing to show") return "No checked card fits this question";
  if (r.startsWith("chemical not verified")) return `Asked about a chemical that is not approved for this use (${r.split(": ")[1] ?? ""})`;
  if (r.startsWith("failed safety checks")) return "The answer failed a safety check, so it was not shown";
  if (r === "escalate_or_emergency") return "⚠️ Possible poisoning or distress — urgent";
  if (r === "escalate_vet") return "Animal health question (needs a vet)";
  if (r.startsWith("question tree")) return "The yes/no questions could not decide the problem";
  return r;
}

type Esc = {
  id: string;
  created_at: string;
  status: string;
  reason: string;
  resolution_note: string | null;
  answer_id: string | null;
  question: { text: string; language: string | null; input_mode: string | null } | { text: string }[] | null;
};

type Bad = {
  created_at: string;
  answer: { id: string; question: { text: string } | { text: string }[] | null } | null;
};

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

/** Questions the bot handed to a person, and answers farmers marked "not helpful". */
export default async function FollowUpsPage({ searchParams }: PageProps<"/admin/followups">) {
  const { supabase } = await requireAdmin();
  const show = pick((await searchParams).show) || "todo";

  let q = supabase
    .from("escalations")
    .select("id, created_at, status, reason, resolution_note, answer_id, question:messages(text, language, input_mode)")
    .order("created_at", { ascending: false })
    .limit(300);
  if (show === "todo") q = q.in("status", ["open", "in_progress"]);
  if (show === "done") q = q.in("status", ["resolved", "closed"]);
  const [{ data, error }, { data: badData }, { count: openCount }] = await Promise.all([
    q,
    supabase
      .from("feedback")
      .select("created_at, answer:answers(id, question:messages(text))")
      .eq("rating", "not_helpful")
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("escalations").select("id", { count: "exact", head: true }).in("status", ["open", "in_progress"]),
  ]);
  const rows = (data ?? []) as unknown as Esc[];
  const bad = (badData ?? []) as unknown as Bad[];

  const tab = (key: string, label: string) => (
    <Link
      href={`/admin/followups?show=${key}`}
      className={`rounded-xl px-4 py-2 font-semibold ${show === key ? "bg-stone-800 text-white" : "bg-white hover:bg-stone-200"}`}
    >
      {label}
    </Link>
  );

  return (
    <>
      <h1 className="text-3xl font-bold">Expert follow-up</h1>
      <p className="max-w-4xl text-stone-700">
        Questions the bot could not answer safely and handed to a person. Note what you found out and mark each one as solved. Farmers do not leave
        phone numbers, so use these to find gaps in the cards and add or fix cards.
      </p>
      <div className="flex flex-wrap gap-2">
        {tab("todo", `To do (${openCount ?? 0})`)}
        {tab("done", "Solved / closed")}
        {tab("all", "All")}
      </div>
      {error && <p className="rounded-xl bg-red-50 p-4 text-red-900">{error.message}</p>}

      <div className="flex flex-col gap-3">
        {rows.map((r) => {
          const question = one(r.question);
          const st = STATUS[r.status] ?? STATUS.open;
          return (
            <section key={r.id} className="flex flex-col gap-3 rounded-2xl bg-white p-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className={`rounded-full px-3 py-1 text-sm font-bold ${st.color}`}>{st.label}</span>
                <span className="text-base text-stone-600">{indiaTime(r.created_at)}</span>
                {r.answer_id && (
                  <Link href={`/admin/questions/${r.answer_id}`} className="ml-auto font-semibold underline">
                    See full answer
                  </Link>
                )}
              </div>
              <p className="text-xl font-semibold">“{question?.text ?? "(question deleted)"}”</p>
              <p className="text-stone-700">Why: {reasonText(r.reason)}</p>
              <form action={updateFollowUp} className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="id" value={r.id} />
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
                  Expert note
                  <input
                    name="note"
                    defaultValue={r.resolution_note ?? ""}
                    maxLength={2000}
                    placeholder="e.g. Added a card for this problem"
                    className="h-12 rounded-xl border-2 border-stone-400 px-3"
                  />
                </label>
                <button className="h-12 rounded-xl bg-green-800 px-5 font-bold text-white hover:bg-green-900">Save</button>
              </form>
            </section>
          );
        })}
        {rows.length === 0 && <p className="rounded-2xl bg-white p-6 text-center text-stone-600">Nothing here. 🎉</p>}
      </div>

      <h2 className="mt-4 text-2xl font-bold">Farmers said “not helpful” 👎</h2>
      <div className="overflow-x-auto rounded-2xl bg-white">
        <table className="w-full text-left text-base">
          <tbody>
            {bad.map((b, i) => (
              <tr key={i} className="border-b border-stone-200">
                <td className="whitespace-nowrap p-3 text-stone-600">{indiaTime(b.created_at)}</td>
                <td className="p-3">
                  {b.answer ? (
                    <Link href={`/admin/questions/${b.answer.id}`} className="font-semibold underline">
                      {one(b.answer.question)?.text ?? "(question)"}
                    </Link>
                  ) : (
                    "(deleted)"
                  )}
                </td>
              </tr>
            ))}
            {bad.length === 0 && (
              <tr>
                <td className="p-6 text-center text-stone-600">No 👎 ratings yet.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
