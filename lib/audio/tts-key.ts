import { createHash } from "node:crypto";

/** Same text + language + voice + model -> same key, so audio is made (and paid for) only once. */
export function ttsCacheKey(text: string, language: string, voice: string, model: string): string {
  return createHash("sha256").update(JSON.stringify([text.normalize("NFC").trim(), language, voice, model])).digest("hex");
}

export function ttsStoragePath(key: string, language: string): string {
  return `${language}/${key.slice(0, 2)}/${key}.mp3`;
}
