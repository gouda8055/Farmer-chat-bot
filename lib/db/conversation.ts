import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Answer } from "@/lib/ladder/types";

/**
 * Saves each question and answer (minimum data, DPDP Act): the browser's
 * random id is stored only as a salted hash, never as is. No names or phone
 * numbers are collected.
 */
export { hashSessionId } from "./session-hash";

export function displayText(a: Answer): string {
  return [a.title, ...a.sections.flatMap((s) => [s.heading ?? "", ...s.items])].filter(Boolean).join("\n");
}

async function must<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await query;
  if (error || data === null) throw new Error(`Could not save ${what}: ${error?.message ?? "no data"}`);
  return data;
}

export async function sessionFor(db: SupabaseClient, sessionHash: string, region: string, language: string): Promise<string> {
  const row = await must(
    db
      .from("sessions")
      .upsert({ session_hash: sessionHash, region_code: region, language, last_seen_at: new Date().toISOString() }, { onConflict: "session_hash" })
      .select("id")
      .single(),
    "the session",
  );
  return (row as unknown as { id: string }).id;
}

export async function saveExchange(
  db: SupabaseClient,
  input: { sessionId: string; language: string; question: string; inputMode: "text" | "button" | "voice" | "document"; answer: Answer; ip?: string | null },
): Promise<string> {
  const { sessionId, language, question, inputMode, answer, ip } = input;
  const q = (await must(
    db.from("messages").insert({ session_id: sessionId, role: "farmer", input_mode: inputMode, language, text: question }).select("id").single(),
    "the question",
  )) as { id: string };
  if (ip) {
    // Testing aid: the IP is wiped after 7 days. A failure here never blocks the answer.
    const { error } = await db.from("request_ips").insert({ message_id: q.id, ip });
    if (error) console.error("Could not save the IP address:", error.message);
    const { error: purgeError } = await db.rpc("purge_expired_ips");
    if (purgeError) console.error("Could not wipe old IP addresses:", purgeError.message);
  }
  const text = displayText(answer);
  await must(db.from("messages").insert({ session_id: sessionId, role: "bot", language, text }).select("id").single(), "the reply");
  const saved = (await must(
    db
      .from("answers")
      .insert({
        session_id: sessionId,
        question_message_id: q.id,
        ladder_level: answer.level,
        display_text: text,
        spoken_text: answer.spoken,
        sources: answer.sources,
        trace: { steps: answer.trace, matched: answer.matched ?? null, rule: answer.rule ?? null },
        escalated: answer.escalated,
      })
      .select("id")
      .single(),
    "the answer",
  )) as { id: string };
  if (answer.escalated) {
    await must(
      db
        .from("escalations")
        .insert({ session_id: sessionId, answer_id: saved.id, question_message_id: q.id, reason: (answer.escalation_reason ?? "escalated").slice(0, 500) })
        .select("id")
        .single(),
      "the escalation",
    );
  }
  return saved.id;
}

export async function saveFeedback(db: SupabaseClient, sessionId: string, answerId: string, rating: "helpful" | "not_helpful"): Promise<boolean> {
  const { data } = await db.from("answers").select("id").eq("id", answerId).eq("session_id", sessionId).maybeSingle();
  if (!data) return false;
  const { error } = await db.from("feedback").insert({ answer_id: answerId, rating });
  return !error;
}
