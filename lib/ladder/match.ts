/**
 * Finding the right published content for a question, without AI:
 *   L3 matchFaq     — ready-made answers (question + other ways of asking)
 *   L4 matchScheme  — a scheme named in the question
 *   L4 matchDisease — a disease / pest card by name, crop and symptoms
 *   L5 matchTree    — a step-by-step question tree for the crop + symptom
 */
import type { DiseaseItem, FaqItem, Knowledge, SchemeItem, TreeItem } from "./types";
import type { Understanding } from "./understand";
import { containsPhrase, contentTokens, coverage, normalise, sameWord } from "./text";

export type Scored<T> = { item: T; score: number };

function best<S extends { score: number }>(list: S[]): { top?: S; second?: S } {
  const sorted = [...list].sort((a, b) => b.score - a.score);
  return { top: sorted[0], second: sorted[1] };
}

// ---------- L3 FAQ ----------

/** How well a question matches one way of asking (0–1). */
export function phraseSimilarity(questionTokens: readonly string[], candidate: string): number {
  const c = contentTokens(normalise(candidate));
  const q = questionTokens.filter((t) => contentTokens(t).length > 0);
  if (c.length === 0 || q.length === 0) return 0;
  return 0.7 * coverage(c, q) + 0.3 * coverage(q, c);
}

export const FAQ_THRESHOLD = 0.6;

export function matchFaq(kb: Knowledge, u: Understanding): Scored<FaqItem> | null {
  const scored = kb.faqs.map((item) => {
    const candidates = [...Object.values(item.body.question), ...item.body.paraphrases];
    return { item, score: Math.max(...candidates.map((c) => phraseSimilarity(u.tokens, c))) };
  });
  const { top, second } = best(scored);
  if (!top || top.score < FAQ_THRESHOLD) return null;
  if (second && top.score - second.score < 0.1) return null;
  return top;
}

// ---------- L4 schemes ----------

/** Words too common to identify a scheme on their own. */
const WEAK = new Set(
  [
    "scheme", "schemes", "yojana", "yojane", "pm", "pradhan", "mantri", "krishi", "kisan", "karnataka", "raitha", "raita",
    "farmer", "farmers", "card", "programme", "program", "mission", "national", "ಯೋಜನೆ", "ಕಿಸಾನ್", "ರೈತ", "ಕೃಷಿ", "ಪಿಎಂ",
    "disease", "pest", "ರೋಗ", "ಹುಳು", "roga", "hula", "hulu",
    "deficiency", "deficient", "shortage", "ಕೊರತೆ", "korate", "korathe",
  ].map((w) => w.normalize("NFC")),
);

const strongTokens = (phrase: string) => contentTokens(normalise(phrase)).filter((t) => !WEAK.has(t));

/**
 * Name phrases of a card: "Blast (leaf and neck)" -> ["Blast (leaf and neck)", "Blast", "leaf and neck"].
 * A piece made only of common words ("deficiency" from "Zinc (Zn) deficiency") is not a name on its own.
 */
function namePhrases(names: readonly string[]): string[] {
  const out = new Set<string>();
  for (const n of names) {
    if (!n) continue;
    out.add(n);
    for (const part of n.split(/[()/]/)) if (part.trim() && strongTokens(part).length > 0) out.add(part.trim());
  }
  return [...out];
}

/** 1 = the question names it fully; 0.67+ = most of the distinctive words. */
function nameScore(tokens: readonly string[], phrases: readonly string[]): number {
  let bestScore = 0;
  for (const p of phrases) {
    const strong = strongTokens(p);
    if (strong.length === 0) {
      if (contentTokens(normalise(p)).length > 0 && containsPhrase(tokens, p)) bestScore = Math.max(bestScore, 1);
      continue;
    }
    const cov = coverage(strong, tokens);
    if (cov === 1 || (cov >= 0.67 && strong.length >= 3)) bestScore = Math.max(bestScore, cov);
  }
  return bestScore;
}

export function matchScheme(kb: Knowledge, u: Understanding): Scored<SchemeItem> | null {
  const scored = kb.schemes.map((item) => {
    let score = nameScore(u.tokens, namePhrases([...Object.values(item.body.name), ...item.body.aliases]));
    if (u.schemeHints.includes(item.id)) score += 0.5;
    return { item, score };
  });
  const { top, second } = best(scored);
  if (!top || top.score < 0.67) return null;
  if (second && second.score >= top.score) return null;
  return top;
}

// ---------- L4 disease / pest cards ----------

export type DiseaseMatch = Scored<DiseaseItem> & { byName: boolean };

export function matchDisease(kb: Knowledge, u: Understanding): { match: DiseaseMatch | null; candidates: DiseaseMatch[] } {
  const cropWords = new Set<string>();
  for (const d of kb.diseases) {
    if (!u.crops.includes(d.body.crop.id)) continue;
    for (const n of [...Object.values(d.body.crop.name), ...d.body.crop.aliases]) for (const t of contentTokens(normalise(n))) cropWords.add(t);
  }
  for (const c of kb.crops) {
    if (!u.crops.includes(c.id)) continue;
    for (const n of [c.id, ...Object.values(c.name), ...c.aliases]) for (const t of contentTokens(normalise(n))) cropWords.add(t);
  }
  const described = contentTokens(u.normalised).filter((t) => ![...cropWords].some((c) => sameWord(t, c)) && !WEAK.has(t));

  const scored: DiseaseMatch[] = [];
  for (const item of kb.diseases) {
    const b = item.body;
    const anyCrop = b.crop.id === "any";
    const cropHit = u.crops.includes(b.crop.id);
    if (u.crops.length > 0 && !cropHit && !anyCrop) continue;
    const phrases = namePhrases([...Object.values(b.name), ...b.local_names, b.scientific_name ?? ""]);
    const named = nameScore(u.tokens, phrases) === 1;
    // Half the name ("ಗುಲಾಬಿ ಹುಳು" for "ಗುಲಾಬಿ ಕಾಯಿಕೊರಕ") counts when the crop matches too.
    const halfNamed = cropHit && phrases.some((p) => {
      const strong = strongTokens(p);
      return strong.length >= 2 && coverage(strong, u.tokens) >= 0.5;
    });
    const hinted = u.cardHints.includes(item.id);
    const byName = named || hinted || halfNamed;
    const symptomWords = b.symptoms.flatMap((s) => Object.values(s)).flatMap((s) => contentTokens(normalise(s)));
    const matched = described.filter((t) => symptomWords.some((w) => sameWord(t, w))).length;
    const sym = described.length ? matched / described.length : 0;
    const lexSym = u.symptoms.filter((s) => symptomWords.some((w) => sameWord(w, s))).length;
    const symptomOk = matched + lexSym >= 2 && sym >= 0.4;
    if (!byName && !symptomOk) continue;
    if (!byName && !cropHit && !anyCrop) continue;
    const score = (byName ? 3 : 0) + (cropHit ? 1 : anyCrop ? 0.5 : 0) + 2 * sym + 0.25 * lexSym;
    scored.push({ item, score, byName });
  }
  const { top, second } = best(scored);
  const candidates = [...scored].sort((a, b) => b.score - a.score);
  if (!top) return { match: null, candidates };
  const clear = !second || top.score - second.score >= 0.5 || (top.byName && !second.byName);
  return { match: clear ? top : null, candidates };
}

// ---------- L5 decision trees ----------

export function matchTree(kb: Knowledge, u: Understanding): TreeItem | null {
  const english = contentTokens(u.normalised);
  for (const tree of kb.trees) {
    const t = tree.body.trigger;
    const crop = t.crop ?? tree.body.crop;
    if (crop && !u.crops.includes(crop)) continue;
    const words = t.symptoms_any ?? [];
    const hit = words.some((w) => u.symptoms.some((s) => sameWord(s, w)) || english.some((q) => sameWord(q, w.toLowerCase())));
    if (hit || (words.length === 0 && crop)) return tree;
  }
  return null;
}

export function treeForCrop(kb: Knowledge, crop: string): TreeItem | null {
  return kb.trees.find((t) => (t.body.trigger.crop ?? t.body.crop) === crop) ?? null;
}
