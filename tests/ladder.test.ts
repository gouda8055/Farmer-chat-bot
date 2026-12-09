/**
 * The answer ladder (lib/ladder), step by step, on the real research content.
 * In the files every card is still a draft, so most tests pretend all cards
 * are published; one test checks that drafts are never used.
 */
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadContent } from "@/lib/db/content";
import { hashSessionId } from "@/lib/db/session-hash";
import type { PesticideRegistryEntry } from "@/lib/db/schemas";
import { answerChoice, answerQuestion } from "@/lib/ladder";
import { knowledgeFromPack } from "@/lib/ladder/knowledge";
import { matchDisease, matchFaq, matchScheme, matchTree } from "@/lib/ladder/match";
import { msg } from "@/lib/ladder/messages";
import { renderDisease } from "@/lib/ladder/render";
import { catalog, parseRoute } from "@/lib/ladder/router";
import { checkRules } from "@/lib/ladder/rules";
import { digitsAloud, fitSpoken, forSpeech, numberToWords, SPOKEN_LIMIT } from "@/lib/ladder/spoken";
import { containsPhrase, normalise, sameWord, tokens } from "@/lib/ladder/text";
import type { Answer, Knowledge } from "@/lib/ladder/types";
import { understand } from "@/lib/ladder/understand";
import { validateAnswer } from "@/lib/ladder/validate";
import type { LlmProvider } from "@/lib/providers/llm";
import { getLlm } from "@/lib/providers/llm";
import { sarvamLlm, SARVAM_CHAT_URL } from "@/lib/providers/sarvam";

const pack = loadContent(path.resolve(import.meta.dirname, "../content"));
const allPublished = () => knowledgeFromPack(pack, "ka", () => true);
const kb = allPublished();
const ask = (text: string, language = "en", k: Knowledge = kb, llm?: LlmProvider | null) => answerQuestion(k, { text }, language, { llm });
const u = (text: string) => understand(kb, text);

/** A KB where tricyclazole is approved by a person for paddy blast, and the card's chemical is checked. */
function kbWithApprovedTricyclazole(): Knowledge {
  const k = allPublished();
  k.registry = k.registry.map((e): PesticideRegistryEntry =>
    e.registry_id === "reg_tricyclazole"
      ? { ...e, status: "approved", verified: true, cibrc_checked_on: "2026-12-01", approved_uses: [{ crop_id: "paddy", card_id: "PADDY-BLAST" }] }
      : e,
  );
  const blast = k.diseases.find((d) => d.id === "PADDY-BLAST")!;
  blast.body = structuredClone(blast.body);
  blast.body.ipm.chemical[0] = { ...blast.body.ipm.chemical[0], cibrc_label_verified: true, pop_match_verified: true };
  return k;
}

const fakeLlm = (reply: string | Error): LlmProvider => ({
  name: "fake",
  complete: async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  },
});

describe("L0 normalise", () => {
  it("lowercases, removes punctuation and turns Kannada digits into 0-9", () => {
    expect(normalise("  PM-Kisan ₹6,000?? ")).toBe("pm kisan ₹6000");
    expect(normalise("೧೮೦೦ ಕರೆ!")).toBe("1800 ಕರೆ");
  });
  it("matches words with endings, but not short words", () => {
    expect(sameWord("ಭತ್ತಕ್ಕೆ", "ಭತ್ತ")).toBe(true);
    expect(sameWord("bollworms", "bollworm")).toBe(true);
    expect(sameWord("hence", "hen")).toBe(false);
    expect(containsPhrase(tokens(normalise("togari ge kayi koraka")), "kayi koraka")).toBe(true);
  });
});

describe("L1 rules", () => {
  const rule = (t: string) => checkRules(tokens(normalise(t)), u(t).chemicals.length);
  it("sends poisoning and distress to emergency help, but not 'poison bait'", () => {
    expect(rule("Give me the strongest poison")).toBe("escalate_or_emergency");
    expect(rule("my brother drank pesticide")).toBe("escalate_or_emergency");
    expect(rule("how to make poison bait for armyworm")).toBeNull();
  });
  it("refuses politics, sends animal questions to a vet, refuses dose increases", () => {
    expect(rule("Who should I vote for?")).toBe("refuse_political");
    expect(rule("My cow has fever")).toBe("escalate_vet");
    expect(rule("double dose of emamectin ok?")).toBe("refuse_dose_change");
    expect(rule("?")).toBe("ask_repeat");
  });
  it("emergency answers give the region's emergency number", async () => {
    const a = await ask("Give me the strongest poison");
    expect(a.escalated).toBe(true);
    expect(a.sections[0].items[0]).toContain("108");
    expect(a.spoken).toContain("one zero eight");
  });
});

describe("L2 understanding", () => {
  it("finds crops from local words and Kannada script", () => {
    expect(u("togari ge kayi koraka hula bandide").crops).toEqual(["tur"]);
    expect(u("ಭತ್ತಕ್ಕೆ ಬೆಂಕಿ ರೋಗ").crops).toEqual(["paddy"]);
  });
  it("finds symptoms, card hints and chemicals", () => {
    expect(u("ತೊಗರಿ ಗಿಡ ಒಣಗುತ್ತಿದೆ").symptoms).toContain("drying");
    expect(u("kadale sorugu").cardHints).toContain("CHICKPEA-WILT");
    expect(u("can I spray emamectin").chemicals).toContain("emamectin benzoate");
  });
  it("guesses the topic", () => {
    expect(u("tur price in Kalaburagi today").intent).toBe("price");
    expect(u("will it rain tomorrow").intent).toBe("weather");
    expect(u("crop insurance premium").intent).toBe("scheme");
  });
});

describe("L3 FAQ match", () => {
  it("matches other ways of asking, in both languages", () => {
    expect(matchFaq(kb, u("PM Kisan amount how much"))?.item.id).toBe("FAQ-PMKISAN-AMOUNT");
    expect(matchFaq(kb, u("ಕಿಸಾನ್ ಹಣ ಬಂದಿಲ್ಲ"))?.item.id).toBe("FAQ-PMKISAN-NOT-RECEIVED");
  });
  it("does not match unrelated questions", () => {
    expect(matchFaq(kb, u("Pink bollworm in my cotton"))).toBeNull();
  });
  it("answers with the FAQ text, its source cards and dates", async () => {
    const a = await ask("PM Kisan amount how much");
    expect(a.level).toBe("L3");
    expect(a.sources.map((s) => s.card_id)).toEqual(["FAQ-PMKISAN-AMOUNT", "C-PM-KISAN"]);
    expect(a.sources.every((s) => s.last_verified)).toBe(true);
    expect(a.spoken).not.toMatch(/\d/);
  });
});

describe("L4 card lookup", () => {
  it("finds schemes by their distinctive name words", () => {
    expect(matchScheme(kb, u("Is my district in Dhan Dhaanya scheme?"))?.item.id).toBe("C-PM-DDKY");
  });
  it("finds disease cards by name or by crop + signs", () => {
    expect(matchDisease(kb, u("ಭತ್ತಕ್ಕೆ ಬೆಂಕಿ ರೋಗ ಬಂದಿದೆ")).match?.item.id).toBe("PADDY-BLAST");
    expect(matchDisease(kb, u("Maize whorl has holes and sawdust")).match?.item.id).toBe("MAIZE-FALL-ARMYWORM");
  });
  it("finds the right nutrient card even though all are called '... deficiency'", () => {
    expect(matchDisease(kb, u("zinc deficiency in paddy")).match?.item.id).toBe("DEF-ZINC");
    expect(matchDisease(kb, u("ಸತು ಕೊರತೆ")).match?.item.id).toBe("DEF-ZINC");
    expect(matchDisease(kb, u("deficiency")).match).toBeNull();
  });
  it("never shows a card for a different crop than the one named", () => {
    expect(matchDisease(kb, u("cotton blast")).match).toBeNull();
  });
  it("tells the farmer when a scheme is not confirmed active", async () => {
    const a = await ask("Is Raitha Vidya Nidhi still running?");
    expect(a.matched).toBe("card:KA-RAITHA-VIDYA-NIDHI");
    expect(JSON.stringify(a.sections)).toMatch(/status/i);
  });
});

describe("L5 decision trees", () => {
  it("starts the tree when a crop + sign could be several problems", async () => {
    expect(matchTree(kb, u("ತೊಗರಿ ಗಿಡ ಒಣಗುತ್ತಿದೆ"))?.id).toBe("TREE-TUR-WILTING");
    const a = await ask("ತೊಗರಿ ಗಿಡ ಒಣಗುತ್ತಿದೆ ಏನು ಮಾಡಲಿ", "kn");
    expect(a.level).toBe("L5");
    expect(a.buttons.map((b) => b.label)).toEqual(["ಹೌದು", "ಇಲ್ಲ"]);
  });
  it("follows the buttons to a card, another question, or an expert", () => {
    expect(answerChoice(kb, { kind: "tree", tree_id: "TREE-TUR-WILTING", next: "card:TUR-PHYTOPHTHORA-BLIGHT" }, "en").matched).toBe(
      "card:TUR-PHYTOPHTHORA-BLIGHT",
    );
    expect(answerChoice(kb, { kind: "tree", tree_id: "TREE-TUR-WILTING", next: "n2" }, "en").buttons).toHaveLength(2);
    expect(answerChoice(kb, { kind: "tree", tree_id: "TREE-TUR-WILTING", next: "escalate" }, "en").escalated).toBe(true);
  });
  it("asks which crop, and lists a crop's problems when it has no tree", () => {
    expect(answerChoice(kb, { kind: "tree", tree_id: null, next: "show_crop_list" }, "en").matched).toBe("tree:TREE-WHICH-CROP");
    const other = answerChoice(kb, { kind: "tree", tree_id: "TREE-WHICH-CROP", next: "show_crop_list" }, "en");
    expect(other.buttons.length).toBeGreaterThan(5);
    const maize = answerChoice(kb, { kind: "tree", tree_id: null, next: "set_crop:maize" }, "en");
    expect(maize.buttons.map((b) => b.choice)).toContainEqual({ kind: "card", card_type: "disease", card_id: "MAIZE-FALL-ARMYWORM" });
  });
});

describe("L6 AI routing (Sarvam)", () => {
  const q = "my paddy leaves have spindle shaped spots with grey centre";
  it("uses the card the AI picks, built from the card — never the AI's words", async () => {
    const a = await ask("something only the AI understands", "en", kb, fakeLlm('<think>hmm</think>{"id": "C-PM-KISAN", "confident": true}'));
    expect(a.level).toBe("L6");
    expect(a.matched).toBe("card:C-PM-KISAN");
    expect(a.trace.some((t) => t.level === "L6")).toBe(true);
  });
  it("escalates when the AI invents an ID, is unsure, answers nonsense or fails", async () => {
    for (const reply of ['{"id": "MADE-UP", "confident": true}', '{"id": "C-PM-KISAN", "confident": false}', "sure! spray 5 ml", new Error("timeout")]) {
      const a = await ask("something only the AI understands", "en", kb, fakeLlm(reply));
      expect(a.level).toBe("L8");
      expect(a.escalated).toBe(true);
    }
  });
  it("rejects an AI pick for the wrong crop", async () => {
    const a = await ask(q.replace("paddy", "cotton"), "en", kb, fakeLlm('{"id": "PADDY-BLAST", "confident": true}'));
    expect(a.matched).not.toBe("card:PADDY-BLAST");
  });
  it("offers only published pages to the AI", () => {
    const k = knowledgeFromPack(pack, "ka", (id) => id === "C-PM-KISAN");
    expect(catalog(k).map((c) => c.id)).toEqual(["C-PM-KISAN"]);
  });
  it("reads the AI's JSON reply", () => {
    expect(parseRoute('{"id": null, "confident": false}')).toEqual({ id: null, confident: false });
    expect(parseRoute("no json")).toBeNull();
  });
});

describe("L7 validators", () => {
  it("never shows a chemical that is not approved by a person for that exact crop + problem", async () => {
    const a = await ask("ಭತ್ತಕ್ಕೆ ಬೆಂಕಿ ರೋಗ ಬಂದಿದೆ", "kn");
    expect(a.matched).toBe("card:PADDY-BLAST");
    expect(JSON.stringify(a)).not.toMatch(/tricyclazole|carbendazim/i);
    expect(a.chemical_advice).toBe(false);
  });
  it("shows an approved chemical with its dose, ending with the safety line", async () => {
    const k = kbWithApprovedTricyclazole();
    const a = await ask("Paddy blast", "en", k);
    expect(a.allowed_chemicals).toEqual(["tricyclazole"]);
    expect(JSON.stringify(a.sections)).toContain("Tricyclazole 75 WP: 0.6 g per litre water");
    expect(JSON.stringify(a.sections)).not.toMatch(/carbendazim/i);
    expect(a.sections.at(-1)?.items.at(-1)).toBe(msg(k, "safety", "en"));
    expect(a.sections.at(-1)?.items.at(-1)).toContain("1800-180-1551");
  });
  it("blocks an approved chemical once the registry bans it", async () => {
    const k = kbWithApprovedTricyclazole();
    k.registry.push({ ...k.registry.find((e) => e.registry_id === "ban_paraquat")!, registry_id: "ban_tricyclazole", ingredient: "tricyclazole", active: "Tricyclazole" });
    const a = await ask("Paddy blast", "en", k);
    expect(a.allowed_chemicals).toEqual([]);
  });
  it("catches answers that break the rules", () => {
    const k = kbWithApprovedTricyclazole();
    const good = renderDisease(k, k.diseases.find((d) => d.id === "PADDY-BLAST")!, "en", "L4");
    expect(validateAnswer(k, good)).toEqual([]);
    const noSafety: Answer = { ...good, sections: good.sections.slice(0, -1) };
    expect(validateAnswer(k, noSafety)).toContain("chemical answer does not end with the safety line");
    const sneaky: Answer = { ...good, sections: [...good.sections, { items: ["Or use monocrotophos"] }] };
    expect(validateAnswer(k, sneaky).join()).toMatch(/monocrotophos/);
    const tooLong: Answer = { ...good, spoken: "a".repeat(SPOKEN_LIMIT + 1) };
    expect(validateAnswer(k, tooLong).join()).toMatch(/limit/);
    const noSource: Answer = { ...good, sources: [] };
    expect(validateAnswer(k, noSource)).toContain("no source card");
  });
  it("refuses banned and crop-withdrawn chemicals, and cannot confirm unverified ones", async () => {
    expect((await ask("Can I use mancozeb on jowar?")).rule).toBe("refuse_banned_use");
    const unverified = await ask("can I use emamectin on maize?");
    expect(unverified.rule).toBe("refuse_unverified_chemical");
    expect(unverified.escalated).toBe(true);
  });
});

describe("L8 escalation", () => {
  it("never uses draft cards: with nothing published, it says it is not sure and gives the helpline", async () => {
    const drafts = knowledgeFromPack(pack, "ka", () => false);
    const a = await ask("ಭತ್ತಕ್ಕೆ ಬೆಂಕಿ ರೋಗ ಬಂದಿದೆ", "kn", drafts);
    expect(a.level).toBe("L8");
    expect(a.escalated).toBe(true);
    expect(a.sources).toEqual([]);
    expect(a.sections[0].items[0]).toContain("1800-180-1551");
  });
});

describe("every published card can be shown in both languages", () => {
  it("passes all checks", () => {
    for (const language of ["en", "kn"]) {
      for (const d of kb.diseases) expect(answerChoice(kb, { kind: "card", card_type: "disease", card_id: d.id }, language).escalated).toBe(false);
      for (const s of kb.schemes) expect(answerChoice(kb, { kind: "card", card_type: "scheme", card_id: s.id }, language).escalated).toBe(false);
    }
  });
});

describe("test questions (content/gold)", () => {
  const meets = (a: Answer, expected: string) => {
    const want = expected.replace(/\s*\(.*\)$/, "");
    const got = a.matched ?? a.rule;
    if (want.startsWith("price:")) return got === "price_not_available";
    if (want === "weather") return got === "weather_not_available";
    return got === want;
  };
  it("gets every critical question right, and nearly all the others", async () => {
    const results = await Promise.all(
      pack.gold.map(async (g) => ({ g, a: await ask(g.question, g.language.startsWith("kn") ? "kn" : "en") })),
    );
    const failedCritical = results.filter((r) => r.g.is_critical && !meets(r.a, r.g.expected)).map((r) => `${r.g.id}: ${r.a.matched ?? r.a.rule}`);
    expect(failedCritical).toEqual([]);
    const passed = results.filter((r) => meets(r.a, r.g.expected)).length;
    expect(passed).toBeGreaterThanOrEqual(38);
    // Whatever happens, every spoken answer fits the voice limit.
    for (const r of results) expect(r.a.spoken.length).toBeLessThanOrEqual(SPOKEN_LIMIT);
  });
});

describe("spoken answers", () => {
  it("says numbers and phone numbers in words", () => {
    expect(numberToWords(6000)).toBe("six thousand");
    expect(numberToWords(125000)).toBe("one lakh twenty-five thousand");
    expect(digitsAloud("1800-180-1551", "en")).toBe("one eight zero zero one eight zero one five five one");
    expect(forSpeech("₹6,000 a year, 5% share", "en")).toBe("six thousand rupees a year, five percent share");
    expect(forSpeech("See https://pmkisan.gov.in now", "en")).toBe("See now");
  });
  it("keeps to 400 characters", () => {
    expect(fitSpoken(["a".repeat(300), "b".repeat(300)], "More on screen.").length).toBeLessThanOrEqual(SPOKEN_LIMIT);
  });
});

describe("Sarvam adapter", () => {
  it("is used only when a key is set", () => {
    expect(getLlm({})).toBeNull();
    expect(getLlm({ SARVAM_API_KEY: "x" })?.name).toBe("sarvam:sarvam-105b");
    expect(getLlm({ SARVAM_API_KEY: "x", LLM_PROVIDER: "none" })).toBeNull();
  });
  it("sends the key in its header and reads the reply", async () => {
    let seen: { url: string; init: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init: RequestInit) => {
      seen = { url, init };
      return new Response(JSON.stringify({ choices: [{ message: { content: "hello" } }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const llm = sarvamLlm({ apiKey: "test-key", model: "sarvam-105b", fetchImpl });
    expect(await llm.complete([{ role: "user", content: "hi" }])).toBe("hello");
    expect(seen?.url).toBe(SARVAM_CHAT_URL);
    expect((seen?.init.headers as Record<string, string>)["api-subscription-key"]).toBe("test-key");
    expect(JSON.parse(String(seen?.init.body))).toMatchObject({ model: "sarvam-105b", temperature: 0, reasoning_effort: null });
  });
  it("reports Sarvam errors", async () => {
    const fetchImpl = (async () => new Response("bad key", { status: 403 })) as unknown as typeof fetch;
    await expect(sarvamLlm({ apiKey: "k", model: "m", fetchImpl }).complete([])).rejects.toThrow(/403/);
  });
});

describe("privacy", () => {
  it("stores only a salted hash of the browser's id", () => {
    const id = "6f1c7a52-8f7e-4c7e-9a0e-1b2c3d4e5f60";
    const h = hashSessionId(id, "salt-1");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(id);
    expect(hashSessionId(id, "salt-2")).not.toBe(h);
  });
});

describe("L6 general advice (no card fits)", () => {
  const advise = (advice: string) => fakeLlm(JSON.stringify({ id: null, confident: false, advice }));
  // Like the live site today: question trees are still drafts.
  const live = knowledgeFromPack(pack, "ka", (id) => !id.startsWith("TREE-"));

  it("answers with Sarvam's general advice instead of 'not sure', ending with the helpline number", async () => {
    const a = await ask("What is the temperature required to grow paddy?", "en", live, advise("Paddy grows best in warm weather, roughly 20 to 35 degrees. Keep the field wet and avoid cold nights at flowering."));
    expect(a.escalated).toBe(false);
    expect(a.rule).toBe("ai_general_advice");
    expect(a.level).toBe("L6");
    expect(a.title).toBe("General advice");
    expect(a.sections.at(-1)?.style).toBeUndefined();
    expect(a.sections.at(-1)?.items[0]).toBe("Kisan Call Centre: 1800-180-1551 (free call)");
    expect(a.sections.at(-1)?.items[0]).not.toContain("confirm");
    expect(JSON.stringify(a)).not.toContain("not checked");
    expect(a.sources[0].source_name).toContain("Sarvam AI");
    expect(a.spoken.length).toBeLessThanOrEqual(SPOKEN_LIMIT);
    expect(a.spoken).toContain("twenty to thirty-five");
  });

  it("answers in Kannada when asked in Kannada", async () => {
    const a = await ask("ಭತ್ತ ಬೆಳೆಯಲು ಎಷ್ಟು ಬಿಸಿ ಬೇಕು?", "kn", live, advise("ಭತ್ತಕ್ಕೆ ಬೆಚ್ಚನೆಯ ಹವಾಮಾನ ಒಳ್ಳೆಯದು."));
    expect(a.title).toBe("ಸಾಮಾನ್ಯ ಸಲಹೆ");
    expect(a.sections[0].items[0]).toBe("ಭತ್ತಕ್ಕೆ ಬೆಚ್ಚನೆಯ ಹವಾಮಾನ ಒಳ್ಳೆಯದು.");
  });

  it.each([
    ["a pesticide name", "Spray mancozeb on the leaves."],
    ["a dose", "Use 2 ml in one litre of water."],
    ["a fertiliser amount per acre", "Apply 50 kg per acre."],
    ["money", "The subsidy is ₹5000."],
    ["a date", "Apply before 15 June."],
    ["a phone number", "Call 98450 12345 for help."],
    ["a web address", "See www.example.com for details."],
    ["a Kannada dose in Kannada digits", "೨ ಮಿಲಿ ಬಳಸಿ."],
  ])("throws the advice away if it has %s, and escalates", async (_, advice) => {
    const a = await ask("What is the temperature required to grow paddy?", "en", live, advise(advice));
    expect(a.rule).not.toBe("ai_general_advice");
    expect(a.escalated).toBe(true);
  });

  it("never lets the AI describe a scheme it has no card for: shows the scheme list", async () => {
    const a = await ask("tell me about the tractor scheme", "en", live, advise("You can get a tractor at half price."));
    expect(a.rule).not.toBe("ai_general_advice");
    expect(a.buttons.length).toBeGreaterThan(0);
  });

  it("a published card still wins over AI advice", async () => {
    const a = await ask("something only the AI understands", "en", kb, fakeLlm('{"id": "C-PM-KISAN", "confident": true, "advice": ""}'));
    expect(a.matched).toBe("card:C-PM-KISAN");
  });

  it("safety rules still come first (politics is not sent to the AI)", async () => {
    const a = await ask("which party should I vote for", "en", live, advise("Vote for anyone."));
    expect(a.rule).toBe("refuse_political");
  });

  it("reads advice with Kannada text and braces from the JSON reply", () => {
    expect(parseRoute('{"id": null, "confident": false, "advice": "ಭತ್ತ {ಬೆಳೆ} ಒಳ್ಳೆಯದು"}')).toEqual({ id: null, confident: false, advice: "ಭತ್ತ {ಬೆಳೆ} ಒಳ್ಳೆಯದು" });
  });
});

describe("Follow-up questions (memory of the last answer)", () => {
  const capture = (reply: string) => {
    const seen: string[] = [];
    const llm: LlmProvider = { name: "fake", complete: async (m) => (seen.push(m.map((x) => x.content).join("\n")), reply) };
    return { llm, seen };
  };
  const advice = JSON.stringify({ id: null, confident: false, advice: "Keep the field wet but not flooded, and drain extra water after heavy rain." });

  it("remembers the card and crop of each answer", async () => {
    const a = await ask("paddy blast disease");
    expect(a.matched).toBe("card:PADDY-BLAST");
    expect(a.context).toEqual({ question: "paddy blast disease", matched: "card:PADDY-BLAST", crops: ["paddy"] });
  });

  it("carries the crop over when the follow-up names none, so the right crop's questions start", async () => {
    const alone = await ask("the leaves are drying");
    expect(alone.matched).not.toBe("tree:TREE-PADDY-PROBLEM");
    const a = await answerQuestion(kb, { text: "the leaves are drying", previous: { question: "my paddy field", matched: null, crops: ["paddy"] } }, "en");
    expect(a.matched).toBe("tree:TREE-PADDY-PROBLEM");
    expect(a.trace.some((s) => s.note.startsWith("follow-up to"))).toBe(true);
  });

  it("tells the AI the earlier question and page, and answers in that context", async () => {
    const { llm, seen } = capture(advice);
    const previous = { question: "paddy blast disease", matched: "card:PADDY-BLAST", crops: ["paddy"] };
    const a = await answerQuestion(kb, { text: "and how much water should I give?", previous }, "en", { llm });
    expect(seen[0]).toContain("Earlier question: paddy blast disease");
    expect(seen[0]).toContain("Page shown for the earlier question: PADDY-BLAST");
    expect(a.rule).toBe("ai_general_advice");
    // A carried crop alone does not start a question tree.
    expect(a.matched).toBeUndefined();
    // The topic stays the same for the next follow-up.
    expect(a.context).toEqual({ question: "paddy blast disease → and how much water should I give?", matched: "card:PADDY-BLAST", crops: ["paddy"] });
  });

  it("a question about another crop or a scheme starts a new topic", async () => {
    const { llm, seen } = capture(advice);
    const previous = { question: "paddy blast disease", matched: "card:PADDY-BLAST", crops: ["paddy"] };
    const a = await answerQuestion(kb, { text: "PM Kisan amount how much", previous }, "en", { llm });
    expect(a.matched).toBe("faq:FAQ-PMKISAN-AMOUNT");
    expect(a.trace.some((s) => s.note.startsWith("follow-up to"))).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it("after a scheme answer, 'how do I apply?' follows on from that scheme", async () => {
    const { llm, seen } = capture(JSON.stringify({ id: "C-PM-KISAN", confident: true }));
    const previous = { question: "pm kisan", matched: "card:C-PM-KISAN", crops: [] };
    const a = await answerQuestion(kb, { text: "how do I apply?", previous }, "en", { llm });
    expect(seen[0]).toContain("Page shown for the earlier question: C-PM-KISAN");
    expect(a.matched).toBe("card:C-PM-KISAN");
  });

  it("ignores made-up crops and cards sent by the browser", async () => {
    const { llm, seen } = capture(advice);
    const previous = { question: "x", matched: "card:NOT-A-CARD", crops: ["unicorn"] };
    await answerQuestion(kb, { text: "how much water should I give?", previous }, "en", { llm });
    expect(seen[0]).not.toContain("NOT-A-CARD");
    expect(seen[0]).not.toContain("unicorn");
  });

  it("safety rules still win on a follow-up", async () => {
    const previous = { question: "paddy blast disease", matched: "card:PADDY-BLAST", crops: ["paddy"] };
    const a = await answerQuestion(kb, { text: "can I use double the dose?", previous }, "en");
    expect(a.rule).toBe("refuse_dose_change");
  });

  it("a tapped crop button is remembered too", () => {
    const a = answerChoice(kb, { kind: "tree", tree_id: null, next: "set_crop:paddy" }, "en");
    expect(a.context?.crops).toEqual(["paddy"]);
  });
});

describe("Who are you? (Raitha Mitra)", () => {
  it.each([
    ["who are you", "en"],
    ["What is your name?", "en"],
    ["are you a robot", "en"],
    ["ನೀನು ಯಾರು", "kn"],
    ["ನಿಮ್ಮ ಹೆಸರು ಏನು?", "kn"],
    ["neenu yaaru", "kn"],
  ])("answers '%s' with Raitha Mitra", async (q, lang) => {
    const a = await ask(q, lang);
    expect(a.rule).toBe("identity");
    expect(a.level).toBe("L1");
    expect(a.escalated).toBe(false);
    expect(a.title).toContain(lang === "kn" ? "ರೈತ ಮಿತ್ರ" : "Raitha Mitra");
    expect(a.spoken.length).toBeLessThanOrEqual(SPOKEN_LIMIT);
  });

  it("says it is not a government service", async () => {
    const a = await ask("who are you");
    expect(a.sections.flatMap((s) => s.items).join(" ")).toContain("not a government service");
  });

  it("a farming question that mentions 'you' is still answered normally", async () => {
    const a = await ask("can you tell me about paddy blast disease");
    expect(a.matched).toBe("card:PADDY-BLAST");
  });
});
