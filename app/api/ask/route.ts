import { NextResponse } from "next/server";
import { clientIp } from "@/lib/db/client-ip";
import { hashSessionId, saveExchange, sessionFor } from "@/lib/db/conversation";
import { loadKnowledge } from "@/lib/db/knowledge-db";
import { supabaseService } from "@/lib/db/supabase-service";
import { answerQuestion } from "@/lib/ladder";
import { AskRequest, toPublic, type AskReply } from "@/lib/ladder/api";
import { getLlm } from "@/lib/providers/llm";

/** A farmer's question (typed text or a tapped button) -> one answer from the ladder. */
export async function POST(request: Request): Promise<NextResponse<AskReply>> {
  const parsed = AskRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const req = parsed.data;
  const region = req.region ?? process.env.DEFAULT_REGION ?? "ka";

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    console.error("/api/ask: SUPABASE_SERVICE_ROLE_KEY is not set");
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const db = supabaseService();

  let kb;
  try {
    kb = await loadKnowledge(db, region);
  } catch (err) {
    console.error("/api/ask: could not load content", err);
    return NextResponse.json({ error: "content_unavailable" }, { status: 503 });
  }
  const language = kb.region.languages.some((l) => l.code === req.language) ? req.language : "en";

  const answer = await answerQuestion(
    kb,
    req.choice ? { choice: req.choice } : { text: req.text ?? "", previous: req.previous ?? null },
    language,
    { llm: getLlm() },
  );

  let answerId: string | null = null;
  const salt = process.env.SESSION_HASH_SALT;
  if (salt) {
    try {
      const sessionId = await sessionFor(db, hashSessionId(req.session_id, salt), region, language);
      answerId = await saveExchange(db, {
        sessionId,
        language,
        question: req.choice ? (req.label ?? JSON.stringify(req.choice)) : (req.text ?? ""),
        inputMode: req.choice ? "button" : req.voice ? "voice" : "text",
        answer,
        ip: clientIp(request.headers),
      });
    } catch (err) {
      // The farmer still gets the answer; the problem is logged for the team.
      console.error("/api/ask: could not save the conversation", err);
    }
  } else {
    console.error("/api/ask: SESSION_HASH_SALT is not set, so the conversation was not saved");
  }

  return NextResponse.json({ answer: toPublic(answer, (id) => kb.schemes.some((x) => x.id === id)), answer_id: answerId });
}
