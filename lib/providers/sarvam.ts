/**
 * Sarvam chat model (https://api.sarvam.ai/v1/chat/completions).
 * The key is sent in the "api-subscription-key" header and never leaves the server.
 */
import type { ChatMessage, LlmProvider } from "./llm";

export const SARVAM_CHAT_URL = "https://api.sarvam.ai/v1/chat/completions";

type Options = { apiKey: string; model: string; timeoutMs?: number; fetchImpl?: typeof fetch };

export function sarvamLlm({ apiKey, model, timeoutMs = 20_000, fetchImpl = fetch }: Options): LlmProvider {
  return {
    name: `sarvam:${model}`,
    async complete(messages: ChatMessage[], options = {}) {
      const res = await fetchImpl(SARVAM_CHAT_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "api-subscription-key": apiKey },
        body: JSON.stringify({ model, messages, temperature: 0, max_tokens: options.maxTokens ?? 1500 }),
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
