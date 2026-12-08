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

// ---------- documents (Sarvam Vision "Parse", field names from the "sarvamai" SDK types) ----------

export const SARVAM_DOC_URL = "https://api.sarvam.ai/doc-ai/v1/job";

type DocOptions = { apiKey: string; timeoutMs?: number; pollMs?: number; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void> };

type ParseResults = {
  documents?: { pages?: { page_num?: number; blocks?: { text?: string; reading_order?: number; layout_tag?: string }[] }[] }[];
};

/** A table comes back as HTML: keep the cell text, one row per line. */
export function tableToText(html: string): string {
  return html
    .replace(/<\/(td|th)>/gi, " | ")
    .replace(/<\/tr>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\|\s*\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** The text of every page, block by block in reading order. */
export function parseResultsText(results: ParseResults): string {
  const out: string[] = [];
  for (const doc of results.documents ?? []) {
    for (const page of [...(doc.pages ?? [])].sort((a, b) => (a.page_num ?? 0) - (b.page_num ?? 0))) {
      for (const b of [...(page.blocks ?? [])].sort((x, y) => (x.reading_order ?? 0) - (y.reading_order ?? 0))) {
        const text = b.layout_tag === "table" || /<table/i.test(b.text ?? "") ? tableToText(b.text ?? "") : (b.text ?? "").trim();
        if (text) out.push(text);
      }
    }
  }
  return out.join("\n");
}

const TERMINAL = new Set(["completed", "partially_completed", "failed", "rejected"]);

export function sarvamDocReader({ apiKey, timeoutMs = 50_000, pollMs = 1500, fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: DocOptions) {
  const headers = { "api-subscription-key": apiKey };
  return {
    name: "sarvam:vision",
    /** Reads a photo or PDF and returns its text. Nothing is stored. */
    async read(file: Uint8Array, filename: string, mime: string, language: string): Promise<string> {
      const started = Date.now();
      const form = new FormData();
      form.append("file", new Blob([file as Uint8Array<ArrayBuffer>], { type: mime }), filename);
      form.append("language", sarvamLanguage(language));
      form.append("output_format", "md");
      const res = await fetchImpl(`${SARVAM_DOC_URL}/parse`, { method: "POST", headers, body: form, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw await failed(res);
      const { job_id } = (await res.json()) as { job_id?: string };
      if (!job_id) throw new Error("Sarvam did not start the document job");
      const job = encodeURIComponent(job_id);
      for (;;) {
        if (Date.now() - started > timeoutMs) throw new Error("Reading the document took too long");
        await sleep(pollMs);
        const s = await fetchImpl(`${SARVAM_DOC_URL}/${job}/status`, { headers, signal: AbortSignal.timeout(10_000) });
        if (!s.ok) throw await failed(s);
        const { status } = (await s.json()) as { status?: string };
        if (!status || !TERMINAL.has(status)) continue;
        if (status === "failed" || status === "rejected") throw new Error(`Sarvam could not read the document (${status})`);
        const r = await fetchImpl(`${SARVAM_DOC_URL}/${job}/results`, { headers, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw await failed(r);
        return parseResultsText((await r.json()) as ParseResults);
      }
    },
  };
}

export type DocReader = ReturnType<typeof sarvamDocReader>;
