/**
 * L2 — what is the farmer asking about? Finds crops, symptoms, chemicals and
 * card / scheme hints using the region's lexicon and the crop list, then
 * guesses the topic (intent). No AI here.
 */
import type { Knowledge } from "./types";
import { containsPhrase, normalise, sameWord, tokens } from "./text";

export type Intent = "disease_pest" | "scheme" | "price" | "weather" | "helpline" | "emergency_check" | "unknown";

export type Understanding = {
  normalised: string;
  tokens: string[];
  crops: string[];
  symptoms: string[];
  cardHints: string[];
  schemeHints: string[];
  chemicals: string[];
  intent: Intent;
};

const INTENT_WORDS: Record<Exclude<Intent, "unknown" | "emergency_check">, string[]> = {
  price: ["price", "prices", "rate", "market", "mandi", "apmc", "ದರ", "ಬೆಲೆ", "ಮಾರುಕಟ್ಟೆ", "dara", "bele"],
  weather: ["rain", "weather", "forecast", "ಮಳೆ", "ಹವಾಮಾನ", "male", "havamana"],
  scheme: [
    "scheme", "yojana", "yojane", "subsidy", "loan", "insurance", "pension", "kcc", "kisan", "bima", "ಯೋಜನೆ", "ಸಹಾಯಧನ",
    "ಸಾಲ", "ವಿಮೆ", "ಪಿಂಚಣಿ", "ಕಿಸಾನ್", "ಹಣ", "money", "amount", "apply", "ಅರ್ಜಿ", "sala", "vime",
  ],
  disease_pest: [
    "pest", "pests", "disease", "insect", "worm", "caterpillar", "borer", "spray", "spraying", "leaves", "leaf", "spots",
    "yellow", "drying", "wilting", "rot", "holes", "fungus", "ರೋಗ", "ಹುಳು", "ಕೀಟ", "ಎಲೆ", "ಚುಕ್ಕೆ", "ಹಳದಿ", "ಒಣಗು",
    "roga", "hula", "hulu", "kida",
  ],
  helpline: ["helpline", "phone", "number", "call", "ಸಹಾಯವಾಣಿ", "ಫೋನ್", "ಕರೆ"],
};

/** Every crop with all the names farmers may use for it. */
function cropNames(kb: Knowledge): Map<string, string[]> {
  const names = new Map<string, Set<string>>();
  const add = (id: string, ...words: (string | undefined)[]) => {
    if (!id || id === "any") return;
    const set = names.get(id) ?? new Set<string>();
    for (const w of words) if (w && w.trim()) set.add(w);
    names.set(id, set);
  };
  for (const c of kb.crops) add(c.id, c.id, ...Object.values(c.name), ...c.aliases);
  for (const d of kb.diseases) add(d.body.crop.id, ...Object.values(d.body.crop.name), ...d.body.crop.aliases);
  for (const l of kb.lexicon) if (l.maps_to.crop_id) add(l.maps_to.crop_id, l.term, ...Object.values(l.standard));
  return new Map([...names].map(([id, set]) => [id, [...set].flatMap((n) => n.split(/\s*\/\s*/))]));
}

/** Every chemical the bot knows about: lowercase ingredient names. */
export function knownChemicals(kb: Knowledge): string[] {
  const set = new Set<string>();
  for (const e of kb.registry) set.add(e.ingredient);
  for (const d of kb.diseases) {
    for (const c of d.body.ipm.chemical) set.add(c.ingredient);
    for (const x of d.body.do_not) set.add(x.toLowerCase());
  }
  return [...set].filter((c) => c.length >= 4);
}

/** Does the text mention this chemical? "emamectin" is enough for "emamectin benzoate". */
export function mentionsChemical(textTokens: readonly string[], ingredient: string): boolean {
  if (containsPhrase(textTokens, ingredient)) return true;
  const first = tokens(normalise(ingredient))[0];
  return !!first && first.length >= 6 && textTokens.some((t) => sameWord(t, first));
}

export function understand(kb: Knowledge, text: string): Understanding {
  const normalised = normalise(text);
  const tk = tokens(normalised);
  const has = (p: string) => containsPhrase(tk, p);

  const crops = [...cropNames(kb)].filter(([, names]) => names.some(has)).map(([id]) => id);

  const symptoms = new Set<string>();
  const cardHints = new Set<string>();
  const schemeHints = new Set<string>();
  const hinted = new Set<Intent>();
  for (const l of kb.lexicon) {
    if (!has(l.term)) continue;
    if (l.maps_to.symptom) symptoms.add(l.maps_to.symptom);
    for (const c of l.maps_to.card_hint ?? []) cardHints.add(c);
    for (const s of l.maps_to.scheme_hint ?? []) schemeHints.add(s);
    if (l.maps_to.intent_hint) hinted.add(l.maps_to.intent_hint as Intent);
  }
  for (const s of ["drying", "yellowing", "wilting", "holes", "spots"]) if (has(s)) symptoms.add(s);

  const chemicals = knownChemicals(kb).filter((c) => mentionsChemical(tk, c));

  const scores = Object.entries(INTENT_WORDS).map(([intent, words]) => {
    let score = words.filter(has).length;
    if (hinted.has(intent as Intent)) score += 2;
    if (intent === "disease_pest") score += symptoms.size + cardHints.size * 2 + chemicals.length;
    if (intent === "scheme") score += schemeHints.size * 2;
    return [intent as Intent, score] as const;
  });
  scores.sort((a, b) => b[1] - a[1]);
  let intent: Intent = scores[0][1] > 0 ? scores[0][0] : "unknown";
  if (intent === "unknown" && crops.length > 0) intent = "disease_pest";
  if (hinted.has("emergency_check")) intent = "emergency_check";

  return { normalised, tokens: tk, crops, symptoms: [...symptoms], cardHints: [...cardHints], schemeHints: [...schemeHints], chemicals, intent };
}
