import { NextResponse } from "next/server";
import { clientIp } from "@/lib/db/client-ip";
import { hashSessionId, saveExchange, sessionFor } from "@/lib/db/conversation";
import { loadKnowledge } from "@/lib/db/knowledge-db";
import { supabaseService } from "@/lib/db/supabase-service";
import { toPublic } from "@/lib/ladder/api";
import { DOC_TEXT_MAX, explainDocument } from "@/lib/ladder/document";
import { getLlm } from "@/lib/providers/llm";
import { getDocReader } from "@/lib/providers/speech";

// Reading a document with Sarvam Vision can take up to about a minute.
export const maxDuration = 60;

const DOC_MAX_BYTES = 5 * 1024 * 1024;
const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "application/pdf": "pdf", "image/tiff": "tiff" };

/**
 * "Read my document": a photo or PDF in, a short checked explanation out.
 * The file is passed to Sarvam and then dropped; it is never stored.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const language = String(form?.get("language") ?? "en");
  const session = String(form?.get("session_id") ?? "");
  if (!(file instanceof Blob) || !/^[a-z]{2,3}$/.test(language)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (file.size === 0 || file.size > DOC_MAX_BYTES) return NextResponse.json({ error: "too_big" }, { status: 413 });
  const ext = TYPES[file.type];
  if (!ext) return NextResponse.json({ error: "wrong_type" }, { status: 415 });

  const reader = getDocReader();
  if (!reader || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const db = supabaseService();
  const kb = await loadKnowledge(db, process.env.DEFAULT_REGION ?? "ka").catch(() => null);
  if (!kb) return NextResponse.json({ error: "content_unavailable" }, { status: 503 });
  const lang = kb.region.languages.some((l) => l.code === language) ? language : "en";

  let text: string;
  try {
    text = await reader.read(new Uint8Array(await file.arrayBuffer()), `document.${ext}`, file.type, lang);
  } catch (err) {
    console.error("/api/doc: could not read the document", (err as Error).message);
    return NextResponse.json({ error: "read_failed" }, { status: 502 });
  }
  const answer = await explainDocument(getLlm(), kb, text, lang);

  let answerId: string | null = null;
  const salt = process.env.SESSION_HASH_SALT;
  if (salt && /^[0-9a-f-]{36}$/.test(session)) {
    try {
      const sessionId = await sessionFor(db, hashSessionId(session, salt), kb.region.code, lang);
      answerId = await saveExchange(db, {
        sessionId,
        language: lang,
        question: `[Document sent: ${ext.toUpperCase()}, ${Math.round(file.size / 1024)} KB]`,
        inputMode: "document",
        answer,
        ip: clientIp(request.headers),
      });
    } catch (err) {
      console.error("/api/doc: could not save the conversation", err);
    }
  }
  return NextResponse.json({ answer: toPublic(answer), answer_id: answerId, document_text: text.slice(0, DOC_TEXT_MAX) });
}
