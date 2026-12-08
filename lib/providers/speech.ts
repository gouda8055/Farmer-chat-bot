/**
 * Speech-to-text and text-to-speech go through these adapters, so the
 * provider can be swapped with an environment variable. Today: Sarvam only.
 */
import { sarvamDocReader, sarvamStt, sarvamTts, type DocReader } from "./sarvam";

export type SttProvider = {
  name: string;
  /** 16 kHz mono WAV in, the words heard out ("" when nothing was understood). */
  transcribe(wav: Uint8Array, language: string): Promise<{ transcript: string }>;
};

export type TtsProvider = {
  name: string;
  voice: string;
  model: string;
  speak(text: string, language: string): Promise<{ audio: Uint8Array; contentType: string }>;
};

type Env = Record<string, string | undefined>;

function provider(env: Env, name: string): string | null {
  const p = (env[name] ?? "sarvam").toLowerCase();
  if (p === "none") return null;
  if (p !== "sarvam") throw new Error(`Unknown ${name} "${p}". Use "sarvam" or "none".`);
  return p;
}

/** The configured speech-to-text, or null when none is set up. */
export function getStt(env: Env = process.env): SttProvider | null {
  if (!provider(env, "STT_PROVIDER") || !env.SARVAM_API_KEY) return null;
  return sarvamStt({ apiKey: env.SARVAM_API_KEY, model: env.SARVAM_STT_MODEL || "saaras:v4" });
}

/**
 * The configured text-to-speech, or null. `regionVoice` is the voice named in the
 * region pack; it is used only when it looks like a real voice name (one word).
 */
export function getTts(env: Env = process.env, regionVoice?: string | null): TtsProvider | null {
  if (!provider(env, "TTS_PROVIDER") || !env.SARVAM_API_KEY) return null;
  const speaker = regionVoice && /^[a-z]{2,20}$/.test(regionVoice) ? regionVoice : env.SARVAM_TTS_SPEAKER || "shubh";
  return sarvamTts({ apiKey: env.SARVAM_API_KEY, model: env.SARVAM_TTS_MODEL || "bulbul:v3", speaker });
}

/** The configured document reader (photos and PDFs), or null. DOC_PROVIDER = sarvam | none. */
export function getDocReader(env: Env = process.env): DocReader | null {
  if (!provider(env, "DOC_PROVIDER") || !env.SARVAM_API_KEY) return null;
  return sarvamDocReader({ apiKey: env.SARVAM_API_KEY });
}
