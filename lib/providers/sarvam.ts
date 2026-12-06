/**
 * Sarvam chat model (https://api.sarvam.ai/v1/chat/completions).
 * The key is sent in the "api-subscription-key" header and never leaves the server.
 */
import type { ChatMessage, LlmProvider } from "./llm";
import type { SttProvider, TtsProvider } from "./speech";

export const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";

type Options = { apiKey: string; model: string; timeoutMs?: number; fetchImpl?: typeof fetch };

export function sarvamLlm({ apiKey, model, timeoutMs = 20_000, fetchImpl = fetch }: Options): LlmProvider {
  return {
    name: `sarvam:${model}`,
    async complete(messages: ChatMessage[], options = {}) {
      const res = await fetchImpl(SARVAM_CHAT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "api-subscription-key": apiKey },
        // reasoning_effort: null switches off the slow "thinking" step (it is on by default on sarvam-105b);
        // picking one card from a short list does not need it, and farmers should not wait.
        body: JSON.stringify({ model, messages, temperature: 0, max_tokens: options.maxTokens ?? 1500, reasoning_effort: null }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const detail = (await res.text().catch(() => "")).slice(0, 200);
        throw new Error(`Sarvam answered ${res.status}: ${detail}`);
      }
      const data = (await res.json()) as { choices?: { message?: { content?: string | null } }[] };
      const content = data.choices?.[0]?.message?.content;
      if (typeof content !== "string") throw new Error("Sarvam reply had no message text");
      return content;
    },
  };
}

// ---------- speech (field names from Sarvam's official "sarvamai" SDK types) ----------

export const SARVAM_STT_URL = "https://api.sarvam.ai/speech-to-text";
export const SARVAM_TTS_URL = "https://api.sarvam.ai/text-to-speech";

/** "kn" -> "kn-IN" (Sarvam's language codes). */
export function sarvamLanguage(code: string): string {
  return `${code}-IN`;
}

type SpeechOptions = { apiKey: string; model: string; timeoutMs?: number; fetchImpl?: typeof fetch };

async function failed(res: Response): Promise<Error> {
  const detail = (await res.text().catch(() => "")).slice(0, 200);
  return new Error(`Sarvam answered ${res.status}: ${detail}`);
}

export function sarvamStt({ apiKey, model, timeoutMs = 30_000, fetchImpl = fetch }: SpeechOptions): SttProvider {
  return {
    name: `sarvam:${model}`,
    async transcribe(wav: Uint8Array, language: string) {
      const form = new FormData();
      form.append("file", new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "question.wav");
      form.append("model", model);
      form.append("mode", "transcribe");
      form.append("language_code", sarvamLanguage(language));
      const res = await fetchImpl(SARVAM_STT_URL, {
        method: "POST",
        headers: { "api-subscription-key": apiKey },
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw await failed(res);
      const data = (await res.json()) as { transcript?: unknown };
      return { transcript: typeof data.transcript === "string" ? data.transcript.trim() : "" };
    },
  };
}

export function sarvamTts({ apiKey, model, speaker, timeoutMs = 30_000, fetchImpl = fetch }: SpeechOptions & { speaker: string }): TtsProvider {
  return {
    name: `sarvam:${model}`,
    voice: speaker,
    model,
    async speak(text: string, language: string) {
      const res = await fetchImpl(SARVAM_TTS_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "api-subscription-key": apiKey },
        body: JSON.stringify({ text, language_code: sarvamLanguage(language), speaker, model, output_audio_codec: "mp3" }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) throw await failed(res);
      const data = (await res.json()) as { audios?: unknown };
      const parts = Array.isArray(data.audios) ? data.audios.filter((a): a is string => typeof a === "string") : [];
      if (parts.length === 0) throw new Error("Sarvam reply had no audio");
      const bufs = parts.map((p) => Buffer.from(p, "base64"));
      return { audio: new Uint8Array(Buffer.concat(bufs)), contentType: "audio/mpeg" };
    },
  };
}
