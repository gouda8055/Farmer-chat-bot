import Link from "next/link";
import { cardIds, HOW_ANSWERED, howAnswered, indiaTime, one, since, type HowAnswered, type Source } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/db/admin-auth";

type Row = {
  id: string;
  created_at: string;
  session_id: string;
  ladder_level: string;
  escalated: boolean;
  sources: Source[] | null;
  trace: { rule?: string | null } | null;
  question: { id: string; text: string; input_mode: string | null; language: string | null; request_ips: { ip: string } | { ip: string }[] | null } | null;
  feedback: { rating: string }[] | null;
};

const PERIODS = [
  ["today", "Today"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["all", "All time"],
] as const;

const MODE: Record<string, string> = { voice: "🎤 Voice", text: "⌨️ Typed", button: "👆 Tapped", document: "📄 Document" };
const LIMIT = 500;

const pick = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function QuestionsPage({ searchParams }: PageProps<"/admin/questions">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const period = pick(sp.when) || "7d";
  const lang = pick(sp.lang);
  const how = pick(sp.how) as HowAnswered | "";
  const mode = pick(sp.mode);
  const q = pick(sp.q).trim().toLowerCase();
  const ip = pick(sp.ip).trim();
  const session = pick(sp.session).trim();

  let query = supabase
    .from("answers")
    .select(
      "id, created_at, session_id, ladder_level, escalated, sources, trace, question:messages!inner(id, text, input_mode, language, request_ips(ip)), feedback(rating)",
    )
    .order("created_at", { ascending: false })
    .limit(LIMIT);
  const from = since(period);
  if (from) query = query.gte("created_at", from.toISOString());
  if (lang) query = query.eq("question.language", lang);
  if (mode) query = query.eq("question.input_mode", mode);
  if (/^[0-9a-f-]{36}$/.test(session)) query = query.eq("session_id", session);
  const { data, error } = await query;

  const all = ((data ?? []) as unknown as Row[]).map((r) => ({
    ...r,
    how: howAnswered(r),
    ip: one(r.question?.request_ips)?.ip ?? null,
    rating: r.feedback?.[0]?.rating ?? null,
  }));
  const rows = all.filter(
    (r) => (!how || r.how === how) && (!q || (r.question?.text ?? "").toLowerCase().includes(q)) && (!ip || (r.ip ?? "").includes(ip)),
  );

  const counts = Object.fromEntries(Object.keys(HOW_ANSWERED).map((k) => [k, rows.filter((r) => r.how === k).length])) as Record<HowAnswered, number>;
  const devices = new Set(rows.map((r) => r.session_id)).size;
  const helpful = rows.filter((r) => r.rating === "helpful").length;
  const notHelpful = rows.filter((r) => r.rating === "not_helpful").length;
  const filtered = Boolean(lang || how || mode || q || ip || session);

  return (
    <>
      <h1 className="text-3xl font-bold">Questions asked</h1>
      <p className="max-w-4xl text-stone-700">
        Every question farmers asked and how the bot answered it. Tap a question to see the full answer. Times are India time. IP addresses are
        kept for 7 days only (for testing), then wiped automatically.
      </p>

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4">
        <label className="flex flex-col gap-1 font-semibold">
          When
          <select name="when" defaultValue={period} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            {PERIODS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          How answered
          <select name="how" defaultValue={how} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            <option value="">Any</option>
            {Object.entries(HOW_ANSWERED).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Language
          <select name="lang" defaultValue={lang} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            <option value="">Any</option>
            <option value="kn">Kannada</option>
            <option value="en">English</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Asked by
          <select name="mode" defaultValue={mode} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            <option value="">Any</option>
            <option value="voice">Voice</option>
            <option value="text">Typing</option>
            <option value="button">Tapping a button</option>
            <option value="document">Sending a document</option>
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Words in question
          <input name="q" defaultValue={q} placeholder="e.g. paddy" className="h-12 w-44 rounded-xl border-2 border-stone-400 px-3" />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          IP address
          <input name="ip" defaultValue={ip} placeholder="e.g. 49.37" className="h-12 w-40 rounded-xl border-2 border-stone-400 px-3" />
        </label>
        {session && <input type="hidden" name="session" value={session} />}
        <button className="h-12 rounded-xl bg-stone-800 px-6 font-bold text-white">Show</button>
        {filtered && (
          <Link href={`/admin/questions?when=${period}`} className="h-12 content-center px-2 font-semibold underline">
            Clear filters
          </Link>
        )}
      </form>

      {session && (
        <p className="rounded-xl bg-sky-50 p-3 text-sky-900">
          Showing one conversation only (same phone/browser).{" "}
          <Link href={`/admin/questions?when=${period}`} className="font-semibold underline">
            Show all
          </Link>
        </p>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <Stat label="Questions" value={rows.length} />
        <Stat label="Phones / browsers" value={devices} />
        {(Object.keys(HOW_ANSWERED) as HowAnswered[]).map((k) => (
          <Stat key={k} label={HOW_ANSWERED[k].label} value={counts[k]} color={HOW_ANSWERED[k].color} />
        ))}
        <Stat label="👍 / 👎" value={`${helpful} / ${notHelpful}`} />
      </div>

      {error && <p className="rounded-xl bg-red-50 p-4 text-red-900">{error.message}</p>}
      {all.length === LIMIT && <p className="text-stone-600">Showing the latest {LIMIT}. Pick a shorter period to see older ones.</p>}

      <div className="overflow-x-auto rounded-2xl bg-white">
        <table className="w-full text-left text-base">
          <thead className="border-b-2 border-stone-300">
            <tr>
              <th className="p-3">When</th>
              <th className="p-3">Question</th>
              <th className="p-3">How answered</th>
              <th className="p-3">Card used</th>
              <th className="p-3">Rating</th>
              <th className="p-3">IP address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-stone-200 align-top">
                <td className="whitespace-nowrap p-3">
                  {indiaTime(r.created_at)}
                  <span className="block text-sm text-stone-500">
                    {MODE[r.question?.input_mode ?? ""] ?? "—"} · {r.question?.language === "kn" ? "ಕನ್ನಡ" : "English"}
                  </span>
                </td>
                <td className="p-3">
                  <Link href={`/admin/questions/${r.id}`} className="font-semibold underline decoration-stone-400 hover:decoration-stone-900">
                    {r.question?.text || "(empty)"}
                  </Link>
                </td>
                <td className="p-3">
                  <span className={`whitespace-nowrap rounded-full px-3 py-1 text-sm font-bold ${HOW_ANSWERED[r.how].color}`}>{HOW_ANSWERED[r.how].label}</span>
                </td>
                <td className="p-3 text-sm">{cardIds(r.sources).join(", ") || "—"}</td>
                <td className="p-3">{r.rating === "helpful" ? "👍" : r.rating === "not_helpful" ? "👎" : "—"}</td>
                <td className="whitespace-nowrap p-3 font-mono text-sm">
                  {r.ip ? (
                    <Link href={`/admin/questions?when=${period}&ip=${encodeURIComponent(r.ip)}`} className="underline">
                      {r.ip}
                    </Link>
                  ) : (
                    <span className="text-stone-400">—</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-stone-600">
                  No questions for these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stat({ label, value, color = "bg-white" }: { label: string; value: number | string; color?: string }) {
  return (
    <div className={`rounded-2xl p-3 ${color}`}>
      <div className="text-2xl font-bold">{value}</div>
      <div className="text-sm font-semibold">{label}</div>
    </div>
  );
}
