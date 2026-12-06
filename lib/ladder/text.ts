/**
 * L0 — normalise the farmer's words, plus the small word-matching helpers
 * every later step uses. Works for English, Kannada script and Kannada
 * typed in English letters ("togari ge kayi koraka").
 */

const KANNADA_DIGITS = "೦೧೨೩೪೫೬೭೮೯";

/** Lowercase, Kannada digits -> 0-9, punctuation -> space, single spaces. */
export function normalise(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[೦-೯]/g, (d) => String(KANNADA_DIGITS.indexOf(d)))
    .replace(/[​-‍﻿]/g, "")
    .replace(/(\d),(\d)/g, "$1$2")
    .replace(/[^\p{L}\p{M}\p{N}₹%\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasKannadaScript(text: string): boolean {
  return /[ಀ-೿]/.test(text);
}

/** Words that carry no meaning for matching. */
const STOPWORDS = new Set(
  [
    // English
    "a", "an", "the", "is", "are", "am", "was", "be", "been", "do", "does", "did", "i", "me", "my", "we", "our", "you", "your",
    "it", "its", "this", "that", "there", "these", "those", "to", "of", "in", "on", "at", "for", "from", "with", "by", "and", "or",
    "what", "which", "who", "whom", "how", "when", "where", "why", "much", "many", "can", "could", "should", "will", "would",
    "shall", "may", "have", "has", "had", "get", "got", "give", "any", "some", "please", "tell", "about", "under", "ok", "okay",
    "if", "so", "not", "no", "yes", "all", "every", "still", "today", "now", "also", "use", "using", "need", "needed", "want",
    // Kannada typed in English letters
    "ge", "ide", "enu", "yenu", "madali", "madbeku", "beku", "illa", "hege", "yaava", "yava", "nanna", "namma", "alli", "bandide",
    // Kannada script
    "ಏನು", "ಮಾಡಲಿ", "ಮಾಡಬೇಕು", "ಇದೆ", "ಇದೆಯೇ", "ಬಂದಿದೆ", "ನನ್ನ", "ನಮ್ಮ", "ಯಾವ", "ಹೇಗೆ", "ಎಲ್ಲಿ", "ಬೇಕು", "ಮತ್ತು", "ಅಥವಾ",
    "ಇಲ್ಲ", "ಎಷ್ಟು", "ಆಗಿದೆ", "ಏಕೆ", "ಯಾಕೆ", "ನಾನು", "ಮೇಲೆ",
  ].map((w) => w.normalize("NFC")),
);

export function tokens(normalised: string): string[] {
  return normalised.split(" ").filter(Boolean);
}

/** Tokens without stopwords. */
export function contentTokens(normalised: string): string[] {
  return tokens(normalised).filter((t) => !STOPWORDS.has(t));
}

const len = (s: string) => Array.from(s).length;

function commonPrefix(a: string, b: string): number {
  const x = Array.from(a);
  const y = Array.from(b);
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  return i;
}

/**
 * Same word, allowing endings: "ಭತ್ತಕ್ಕೆ" ~ "ಭತ್ತ", "bollworms" ~ "bollworm",
 * "ಸಿಗುತ್ತಾ" ~ "ಸಿಗುತ್ತದೆ". Short words must match exactly.
 */
export function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const shorter = Math.min(len(a), len(b));
  // Kannada letters often take two code points, so 3 is already a real word.
  const minimum = hasKannadaScript(a) ? 3 : 4;
  if (shorter < minimum) return false;
  const p = commonPrefix(a, b);
  return p >= minimum && p >= Math.ceil(0.75 * shorter);
}

/** Does the question contain this phrase (all its words, in order, next to each other)? */
export function containsPhrase(questionTokens: readonly string[], phrase: string): boolean {
  const p = tokens(normalise(phrase));
  if (p.length === 0 || p.join("").length < 2) return false;
  for (let i = 0; i + p.length <= questionTokens.length; i++) {
    if (p.every((w, j) => sameWord(questionTokens[i + j], w))) return true;
  }
  return false;
}

/** Share of `wanted` words that appear somewhere in `have`. */
export function coverage(wanted: readonly string[], have: readonly string[]): number {
  if (wanted.length === 0) return 0;
  return wanted.filter((w) => have.some((h) => sameWord(h, w))).length / wanted.length;
}

/** Text in the farmer's language, else English, else whatever there is. */
export function pick(text: Record<string, string> | undefined | null, language: string): string {
  if (!text) return "";
  return text[language] ?? text.en ?? Object.values(text)[0] ?? "";
}
