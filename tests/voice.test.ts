/** Voice pieces: WAV recording format, Sarvam speech adapters, read-aloud cache key, home-screen menu, answer kinds. */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ttsCacheKey, ttsStoragePath } from "@/lib/audio/tts-key";
import { downsample, encodeWav, parseWavHeader } from "@/lib/audio/wav";
import { loadContent } from "@/lib/db/content";
import { answerQuestion, answerChoice } from "@/lib/ladder";
import { answerKind, toPublic } from "@/lib/ladder/api";
import { knowledgeFromPack } from "@/lib/ladder/knowledge";
import { buildMenu } from "@/lib/ladder/menu";
import { uiSpeech } from "@/lib/ladder/ui-speech";
import { sarvamStt, sarvamTts, SARVAM_STT_URL, SARVAM_TTS_URL } from "@/lib/providers/sarvam";
import { getStt, getTts } from "@/lib/providers/speech";

const pack = loadContent(path.resolve(import.meta.dirname, "../content"));
const kb = knowledgeFromPack(pack, "ka", () => true);

describe("WAV recording", () => {
  it("makes a 16 kHz mono 16-bit file that the server check accepts", () => {
    const wav = encodeWav(new Float32Array(16_000 * 2));
    expect(parseWavHeader(wav)).toEqual({ rate: 16_000, channels: 1, bits: 16, seconds: 2 });
  });
  it("turns 48 kHz microphone audio into 16 kHz", () => {
    const input = new Float32Array(48_000).fill(0.5);
    const out = downsample(input, 48_000);
    expect(out.length).toBe(16_000);
    expect(out[100]).toBeCloseTo(0.5);
  });
  it("rejects files that are not WAV", () => {
    expect(parseWavHeader(new TextEncoder().encode("not a wav file at all, just some text here....."))).toBeNull();
    expect(parseWavHeader(new Uint8Array(10))).toBeNull();
  });
  it("keeps loud sounds inside the 16-bit range", () => {
    const wav = encodeWav(new Float32Array([2, -2]));
    const v = new DataView(wav.buffer);
    expect(v.getInt16(44, true)).toBe(32767);
    expect(v.getInt16(46, true)).toBe(-32768);
  });
});

function fakeFetch(reply: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply), { status });
  }) as unknown as typeof fetch;
  return { calls, impl };
}

describe("Sarvam speech adapters", () => {
  it("speech-to-text sends the WAV with model, transcribe mode and kn-IN", async () => {
    const f = fakeFetch({ transcript: " ಕಡಲೆ ಒಣಗುತ್ತಿದೆ " });
    const stt = sarvamStt({ apiKey: "k", model: "saaras:v4", fetchImpl: f.impl });
    const out = await stt.transcribe(encodeWav(new Float32Array(1600)), "kn");
    expect(out.transcript).toBe("ಕಡಲೆ ಒಣಗುತ್ತಿದೆ");
    expect(f.calls[0].url).toBe(SARVAM_STT_URL);
    expect((f.calls[0].init.headers as Record<string, string>)["api-subscription-key"]).toBe("k");
    const form = f.calls[0].init.body as FormData;
    expect(form.get("model")).toBe("saaras:v4");
    expect(form.get("mode")).toBe("transcribe");
    expect(form.get("language_code")).toBe("kn-IN");
    expect(form.get("file")).toBeInstanceOf(Blob);
  });
  it("text-to-speech asks for mp3 and joins the audio parts", async () => {
    const f = fakeFetch({ audios: [Buffer.from("ab").toString("base64"), Buffer.from("cd").toString("base64")] });
    const tts = sarvamTts({ apiKey: "k", model: "bulbul:v3", speaker: "shubh", fetchImpl: f.impl });
    const out = await tts.speak("ನಮಸ್ಕಾರ", "kn");
    expect(Buffer.from(out.audio).toString()).toBe("abcd");
    expect(f.calls[0].url).toBe(SARVAM_TTS_URL);
    expect(JSON.parse(String(f.calls[0].init.body))).toEqual({
      text: "ನಮಸ್ಕಾರ",
      language_code: "kn-IN",
      speaker: "shubh",
      model: "bulbul:v3",
      output_audio_codec: "mp3",
    });
  });
  it("reports a Sarvam error instead of returning silence", async () => {
    const f = fakeFetch({ error: "bad key" }, 403);
    await expect(sarvamTts({ apiKey: "k", model: "m", speaker: "s", fetchImpl: f.impl }).speak("x", "en")).rejects.toThrow(/403/);
    await expect(sarvamStt({ apiKey: "k", model: "m", fetchImpl: f.impl }).transcribe(new Uint8Array(), "en")).rejects.toThrow(/403/);
  });
  it("is off without a key, and ignores a region voice that is only a note", () => {
    expect(getStt({})).toBeNull();
    expect(getTts({})).toBeNull();
    expect(getTts({ SARVAM_API_KEY: "k" }, "TODO: choose voice")?.voice).toBe("shubh");
    expect(getTts({ SARVAM_API_KEY: "k" }, "kavya")?.voice).toBe("kavya");
    expect(getStt({ SARVAM_API_KEY: "k", STT_PROVIDER: "none" })).toBeNull();
  });
});

describe("read-aloud cache", () => {
  it("gives the same key for the same text, language, voice and model only", () => {
    const k = ttsCacheKey("ನಮಸ್ಕಾರ", "kn", "shubh", "bulbul:v3");
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(ttsCacheKey(" ನಮಸ್ಕಾರ ", "kn", "shubh", "bulbul:v3")).toBe(k);
    expect(ttsCacheKey("ನಮಸ್ಕಾರ", "en", "shubh", "bulbul:v3")).not.toBe(k);
    expect(ttsCacheKey("ನಮಸ್ಕಾರ", "kn", "kavya", "bulbul:v3")).not.toBe(k);
    expect(ttsStoragePath(k, "kn")).toBe(`kn/${k.slice(0, 2)}/${k}.mp3`);
  });
  it("reads aloud only fixed screen texts, never any text sent in", () => {
    expect(uiSpeech("consent", "kn")).toContain("ಧ್ವನಿ");
    expect(uiSpeech("anything else", "en")).toBeNull();
    expect(uiSpeech("toString", "en")).toBeNull();
  });
});

describe("home-screen menu", () => {
  const menu = buildMenu(kb, "kn");
  it("lists crops in Kannada with English names, priority crops first, never 'any'", () => {
    expect(menu.crops.length).toBeGreaterThan(0);
    expect(menu.crops.some((c) => c.id === "any")).toBe(false);
    expect(menu.crops[0].id).toBe(kb.region.crops_priority.find((id) => menu.crops.some((c) => c.id === id)));
    const chickpea = menu.crops.find((c) => c.id === "chickpea");
    expect(chickpea?.name_en.toLowerCase()).toContain("chickpea");
  });
  it("lists problems that happen in any crop (nutrient shortages) separately", () => {
    expect(menu.any_crop.map((p) => p.id)).toContain("DEF-ZINC");
  });
  it("lists schemes with level and a benefit line, and the free advice helpline", () => {
    expect(menu.schemes.length).toBe(kb.schemes.length);
    expect(menu.schemes.every((s) => ["central", "state", "district"].includes(s.level))).toBe(true);
    expect(menu.helpline.number).toBe("1800-180-1551");
  });
  it("shows only published content", () => {
    const none = knowledgeFromPack(pack, "ka", () => false);
    const empty = buildMenu(none, "en");
    expect(empty.crops).toEqual([]);
    expect(empty.schemes).toEqual([]);
  });
});

describe("answer kinds (which screen shows the answer)", () => {
  const isScheme = (id: string) => kb.schemes.some((s) => s.id === id);
  it("a scheme card -> scheme, a disease card -> disease", async () => {
    const scheme = await answerChoice(kb, { kind: "card", card_type: "scheme", card_id: kb.schemes[0].id }, "en");
    expect(answerKind(scheme, isScheme)).toBe("scheme");
    const disease = await answerChoice(kb, { kind: "card", card_type: "disease", card_id: "DEF-ZINC" }, "en");
    expect(toPublic(disease, isScheme).kind).toBe("disease");
  });
  it("a tree step -> question; a list of crops -> choices", async () => {
    const tree = kb.trees.find((t) => t.body.trigger.crop);
    if (tree) {
      const step = await answerChoice(kb, { kind: "tree", tree_id: null, next: `set_crop:${tree.body.trigger.crop}` }, "en");
      expect(answerKind(step, isScheme)).toBe("question");
    }
    const crops = await answerChoice(kb, { kind: "tree", tree_id: null, next: "show_crop_list" }, "en");
    expect(["choices", "question"]).toContain(answerKind(crops, isScheme));
  });
  it("scheme sections carry layout hints (benefit highlight, document chips, numbered steps)", async () => {
    const a = await answerChoice(kb, { kind: "card", card_type: "scheme", card_id: "KA-FRUITS" }, "en");
    const styles = a.sections.map((s) => s.style).filter(Boolean);
    expect(styles).toContain("highlight");
    expect(styles).toContain("steps");
  });
  it("a political question is plain info, not a card", async () => {
    const a = await answerQuestion(kb, { text: "which party should I vote for" }, "en", { llm: null });
    expect(answerKind(a, isScheme)).toBe("info");
  });
});
