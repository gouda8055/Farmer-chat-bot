import Link from "next/link";
import { notFound } from "next/navigation";
import { HOW_ANSWERED, howAnswered, indiaTime, one, type Source } from "@/lib/admin/activity";
import { requireAdmin } from "@/lib/db/admin-auth";

const LEVELS: Record<string, string> = {
  L0: "Cleaned up the words",
  L1: "Built-in rule",
  L2: "Understood topic and crop",
  L3: "FAQ match",
  L4: "Card lookup",
  L5: "Question tree",
  L6: "Sarvam AI",
  L7: "Safety checks",
  L8: "Sent to expert",
};

const MODE: Record<string, string> = { voice: "🎤 Spoken", text: "⌨️ Typed", button: "👆 Tapped a button", document: "📄 Sent a document" };

/** One question in full: the answer shown, what was spoken, sources and the steps the bot took. */
export default async function QuestionDetail({ params }: PageProps<"/admin/questions/[id]">) {
  const { supabase } = await requireAdmin();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();

  const { data } = await supabase
    .from("answers")
    .select(
      "id, created_at, session_id, ladder_level, display_text, spoken_text, sources, trace, escalated, question:messages(id, text, input_mode, language, request_ips(ip, delete_after)), feedback(rating, created_at)",
    )
    .eq("id", id)
    .maybeSingle();
  if (!data) notFound();

  const a = data as unknown as {
    created_at: string;
    session_id: string;
    ladder_level: string;
    display_text: string;
    spoken_text: string;
    sources: Source[] | null;
    trace: { steps?: { level: string; note: string }[]; matched?: string | null; rule?: string | null } | null;
    escalated: boolean;
    question: { text: string; input_mode: string | null; language: string | null; request_ips: unknown } | null;
    feedback: { rating: string; created_at: string }[] | null;
  };
  const how = HOW_ANSWERED[howAnswered(a)];
  const ip = one(a.question?.request_ips as { ip: string; delete_after: string } | { ip: string; delete_after: string }[] | null);
  const { count } = await supabase.from("answers").select("id", { count: "exact", head: true }).eq("session_id", a.session_id);

  return (
    <>
      <Link href="/admin/questions" className="font-semibold underline">
        ← All questions
      </Link>
      <section className="flex flex-col gap-2 rounded-2xl bg-white p-5">
        <span className="text-base text-stone-600">
          {indiaTime(a.created_at)} · {MODE[a.question?.input_mode ?? ""] ?? "—"} · {a.question?.language === "kn" ? "Kannada" : "English"}
        </span>
        <h1 className="text-2xl font-bold">“{a.question?.text}”</h1>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`rounded-full px-3 py-1 font-bold ${how.color}`}>{how.label}</span>
          <span className="text-stone-600">
            Step {a.ladder_level}: {LEVELS[a.ladder_level] ?? ""}
          </span>
          {a.feedback?.map((f, i) => (
            <span key={i}>{f.rating === "helpful" ? "👍 Farmer found it helpful" : "👎 Farmer said not helpful"}</span>
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">Answer shown on screen</h2>
        <p className="whitespace-pre-line">{a.display_text}</p>
        <h2 className="mt-3 text-xl font-bold">Answer read aloud</h2>
        <p className="whitespace-pre-line text-stone-700">{a.spoken_text}</p>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">Sources</h2>
        {(a.sources ?? []).length === 0 ? (
          <p className="text-stone-600">None (a menu or follow-up question).</p>
        ) : (
          <ul className="list-disc pl-6">
            {(a.sources ?? []).map((s, i) => (
              <li key={i}>
                <b>{s.card_id}</b> ({s.card_type}) — {s.source_name}
                {s.last_verified ? `, checked ${s.last_verified}` : ""}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">Steps the bot took</h2>
        <ol className="list-decimal pl-6">
          {(a.trace?.steps ?? []).map((s, i) => (
            <li key={i}>
              <b>{s.level}</b> {LEVELS[s.level] ? `(${LEVELS[s.level]})` : ""}: {s.note}
            </li>
          ))}
        </ol>
      </section>

      <section className="flex flex-col gap-2 rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">Who asked</h2>
        <p>
          IP address:{" "}
          {ip ? (
            <>
              <span className="font-mono">{ip.ip}</span> <span className="text-stone-600">(wiped on {indiaTime(ip.delete_after)})</span>
            </>
          ) : (
            <span className="text-stone-600">not kept (older than 7 days, or asked before IPs were recorded)</span>
          )}
        </p>
        <p>
          This phone/browser asked {count ?? 1} question{count === 1 ? "" : "s"}.{" "}
          <Link href={`/admin/questions?when=all&session=${a.session_id}`} className="font-semibold underline">
            See the whole conversation
          </Link>
        </p>
      </section>
    </>
  );
}
