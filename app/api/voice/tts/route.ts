import { z } from "zod";
import { NextResponse } from "next/server";
import { hashSessionId } from "@/lib/db/conversation";
import { loadKnowledge } from "@/lib/db/knowledge-db";
import { supabaseService } from "@/lib/db/supabase-service";
import { cachedSpeech } from "@/lib/db/tts-cache";
import { uiSpeech } from "@/lib/ladder/ui-speech";
import { getTts } from "@/lib/providers/speech";
import { fetchForecast, weatherSpoken } from "@/lib/weather/forecast";
import { resolveWhere, WhereQuery } from "@/lib/weather/where";

/**
 * Read aloud: either one of the bot's own saved answers (only for the session
 * that got it), one fixed screen text from a short list, or the weather report the
 * server itself builds from the forecast. Never any other text,
 * so nobody can use this to spend the speech credits on their own words.
 */
const Body = z.union([
  z.object({ session_id: z.uuid(), answer_id: z.uuid() }),
  z.object({ ui_key: z.string().max(40), language: z.string().regex(/^[a-z]{2,3}$/) }),
  z.object({ weather: WhereQuery, language: z.enum(["kn", "en"]), updated: z.string().max(40).optional() }),
]);

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const db = supabaseService();
  const req = parsed.data;

  let text: string | null = null;
  let language = "en";
  let region = process.env.DEFAULT_REGION ?? "ka";
  if ("ui_key" in req) {
    language = req.language;
    text = uiSpeech(req.ui_key, language);
  } else if ("weather" in req) {
    language = req.language;
    const where = resolveWhere(req.weather, region);
    if (!where) return NextResponse.json({ error: "bad_place" }, { status: 400 });
    try {
      text = weatherSpoken(await fetchForecast(where.lat, where.lon), where.name[req.language], req.language);
    } catch {
      return NextResponse.json({ error: "weather_unavailable" }, { status: 502 });
    }
  } else {
    const salt = process.env.SESSION_HASH_SALT;
    if (!salt) return NextResponse.json({ error: "not_configured" }, { status: 503 });
    const { data: session } = await db.from("sessions").select("id, region_code").eq("session_hash", hashSessionId(req.session_id, salt)).maybeSingle();
    if (session) {
      region = (session.region_code as string | null) ?? region;
      const { data: answer } = await db
        .from("answers")
        .select("spoken_text, question_message_id")
        .eq("id", req.answer_id)
        .eq("session_id", session.id as string)
        .maybeSingle();
      if (answer) {
        text = (answer.spoken_text as string | null) ?? null;
        const { data: q } = await db.from("messages").select("language").eq("id", answer.question_message_id as string).maybeSingle();
        language = (q?.language as string | null) ?? "en";
      }
    }
  }
  if (!text) return NextResponse.json({ error: "not_found" }, { status: 404 });

  let regionVoice: string | null = null;
  try {
    const kb = await loadKnowledge(db, region);
    regionVoice = kb.region.languages.find((l) => l.code === language)?.tts_voice ?? null;
  } catch {
    // Use the default voice.
  }
  const tts = getTts(process.env, regionVoice);
  if (!tts) return NextResponse.json({ error: "voice_not_configured" }, { status: 503 });

  try {
    const { audio, cached } = await cachedSpeech(db, tts, text, language);
    return new NextResponse(audio as Uint8Array<ArrayBuffer>, {
      headers: { "content-type": "audio/mpeg", "cache-control": "private, max-age=86400", "x-tts-cache": cached ? "hit" : "miss" },
    });
  } catch (err) {
    console.error("/api/voice/tts: speech service failed", err);
    return NextResponse.json({ error: "tts_failed" }, { status: 502 });
  }
}
