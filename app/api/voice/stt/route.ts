import { NextResponse } from "next/server";
import { MAX_SECONDS, parseWavHeader, TARGET_RATE } from "@/lib/audio/wav";
import { getStt } from "@/lib/providers/speech";

/**
 * Farmer's voice question -> text. The recording is sent to the speech service
 * and then dropped: it is never stored (so there is nothing to delete later).
 */
const MAX_BYTES = 44 + Math.ceil((MAX_SECONDS + 0.5) * TARGET_RATE * 2);

export async function POST(request: Request) {
  const stt = getStt();
  if (!stt) return NextResponse.json({ error: "voice_not_configured" }, { status: 503 });

  const form = await request.formData().catch(() => null);
  const file = form?.get("audio");
  const language = String(form?.get("language") ?? "en");
  if (!(file instanceof Blob) || !/^[a-z]{2,3}$/.test(language)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "too_long" }, { status: 413 });

  const wav = new Uint8Array(await file.arrayBuffer());
  const info = parseWavHeader(wav);
  if (!info || info.rate !== TARGET_RATE || info.channels !== 1 || info.bits !== 16) {
    return NextResponse.json({ error: "bad_audio" }, { status: 400 });
  }
  if (info.seconds > MAX_SECONDS + 0.5) return NextResponse.json({ error: "too_long" }, { status: 413 });
  if (info.seconds < 0.3) return NextResponse.json({ transcript: "", empty: true });

  try {
    const { transcript } = await stt.transcribe(wav, language);
    const text = transcript.slice(0, 500);
    return NextResponse.json({ transcript: text, empty: text.replace(/[\s.,!?।]/g, "").length === 0 });
  } catch (err) {
    console.error("/api/voice/stt: speech service failed", err);
    return NextResponse.json({ error: "stt_failed" }, { status: 502 });
  }
}
