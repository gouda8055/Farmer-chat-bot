import { NextResponse } from "next/server";
import { hashSessionId, saveFeedback } from "@/lib/db/conversation";
import { supabaseService } from "@/lib/db/supabase-service";
import { FeedbackRequest } from "@/lib/ladder/api";

/** Thumbs up / down on an answer. Only the session that got the answer can rate it. */
export async function POST(request: Request) {
  const parsed = FeedbackRequest.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false }, { status: 400 });
  const salt = process.env.SESSION_HASH_SALT;
  if (!salt || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ ok: false }, { status: 503 });
  const db = supabaseService();
  const hash = hashSessionId(parsed.data.session_id, salt);
  const { data } = await db.from("sessions").select("id").eq("session_hash", hash).maybeSingle();
  if (!data) return NextResponse.json({ ok: false }, { status: 404 });
  const ok = await saveFeedback(db, (data as { id: string }).id, parsed.data.answer_id, parsed.data.rating);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
