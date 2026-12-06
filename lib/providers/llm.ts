/**
 * Every AI text model goes through this adapter, so the provider can be
 * swapped with an environment variable (LLM_PROVIDER). Today: Sarvam only.
 */
import { sarvamLlm } from "./sarvam";

export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export type LlmProvider = {
  name: string;
  complete(messages: ChatMessage[], options?: { maxTokens?: number }): Promise<string>;
};

/** The configured AI model, or null when none is set up (the ladder then skips L6). */
export function getLlm(env: Record<string, string | undefined> = process.env): LlmProvider | null {
  const provider = (env.LLM_PROVIDER ?? "sarvam").toLowerCase();
  if (provider === "none") return null;
  if (provider === "sarvam") {
    const key = env.SARVAM_API_KEY;
    if (!key) return null;
    return sarvamLlm({ apiKey: key, model: env.SARVAM_CHAT_MODEL || "sarvam-105b" });
  }
  throw new Error(`Unknown LLM_PROVIDER "${provider}". Use "sarvam" or "none".`);
}
