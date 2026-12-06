import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { ttsCacheKey, ttsStoragePath } from "@/lib/audio/tts-key";
import type { TtsProvider } from "@/lib/providers/speech";

const BUCKET = "tts-audio";

/**
 * Read-aloud audio with a cache: look for the same text + language + voice first
 * (private storage bucket); only if it is missing ask the speech provider, then save it.
 */
export async function cachedSpeech(db: SupabaseClient, tts: TtsProvider, text: string, language: string): Promise<{ audio: Uint8Array; cached: boolean }> {
  const key = ttsCacheKey(text, language, tts.voice, tts.model);
  const { data: row } = await db.from("tts_cache").select("storage_path, hit_count").eq("cache_key", key).maybeSingle();
  if (row) {
    const { data: file } = await db.storage.from(BUCKET).download(row.storage_path as string);
    if (file) {
      await db
        .from("tts_cache")
        .update({ hit_count: ((row.hit_count as number) ?? 0) + 1, last_used_at: new Date().toISOString() })
        .eq("cache_key", key);
      return { audio: new Uint8Array(await file.arrayBuffer()), cached: true };
    }
  }

  const { audio } = await tts.speak(text, language);
  const path = ttsStoragePath(key, language);
  try {
    const up = await db.storage.from(BUCKET).upload(path, audio, { contentType: "audio/mpeg", upsert: true });
    if (up.error) throw new Error(up.error.message);
    const ins = await db
      .from("tts_cache")
      .upsert({ cache_key: key, language, voice: tts.voice, provider: tts.name, storage_path: path, char_count: text.length }, { onConflict: "cache_key" });
    if (ins.error) throw new Error(ins.error.message);
  } catch (err) {
    // The farmer still hears the answer; next time it is simply made again.
    console.error("tts cache: could not save audio", err);
  }
  return { audio, cached: false };
}
