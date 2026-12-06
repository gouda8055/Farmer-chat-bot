/**
 * L6 general advice: when no published card fits, Sarvam's short general
 * answer is shown instead of "I am not sure", clearly labelled as unchecked
 * AI advice. Safety rule 1 still holds: the advice is thrown away if it names
 * a chemical, a dose, money, a date or a phone number / web address. Those
 * come only from published cards.
 */
import { msg } from "./messages";
import { fitSpoken, forSpeech } from "./spoken";
import { normalise, tokens } from "./text";
import { knownChemicals, mentionsChemical } from "./understand";
import type { Answer, Knowledge, LadderLevel } from "./types";

export const ADVICE_MAX = 700;

/** Common crop-protection chemicals and words, in case the registry does not list them. */
const EXTRA_CHEMICALS = [
  "mancozeb", "carbendazim", "imidacloprid", "chlorpyrifos", "monocrotophos", "glyphosate", "paraquat", "atrazine",
  "cypermethrin", "profenofos", "acephate", "thiamethoxam", "propiconazole", "hexaconazole", "tricyclazole",
  "emamectin", "fipronil", "dimethoate", "quinalphos", "copper oxychloride", "streptocycline", "2,4-d", "metalaxyl",
  "endosulfan", "carbofuran", "phorate", "lambda", "spinosad", "chlorantraniliprole", "flubendiamide", "zineb", "thiram",
  "captan", "bordeaux", "sulphur dust", "neem oil",
];

const CHEMICAL_WORDS_KN = ["ಕೀಟನಾಶಕ", "ಶಿಲೀಂಧ್ರನಾಶಕ", "ಕಳೆನಾಶಕ", "ಮ್ಯಾಂಕೋಜೆಬ್", "ಕಾರ್ಬೆಂಡಾಜಿಮ್", "ಇಮಿಡಾಕ್ಲೋಪ್ರಿಡ್", "ಕ್ಲೋರ್‌ಪೈರಿಫಾಸ್", "ಗ್ಲೈಫೋಸೇಟ್"];

const MONTHS = "jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(t|tember)?|oct(ober)?|nov(ember)?|dec(ember)?";

/** Why this advice may not be shown (empty = fine). */
export function adviceProblems(kb: Knowledge, advice: string): string[] {
  const problems: string[] = [];
  // Kannada digits (೦-೯) are checked like 0-9.
  const text = advice.normalize("NFC").replace(/[೦-೯]/g, (d) => String(d.charCodeAt(0) - 0x0ce6));
  const lower = text.toLowerCase();
  if (!text.trim()) problems.push("empty");
  if (text.length > ADVICE_MAX) problems.push("too long");

  const tk = tokens(normalise(text));
  for (const c of [...knownChemicals(kb), ...EXTRA_CHEMICALS]) {
    if (mentionsChemical(tk, c) || lower.includes(c)) problems.push(`names a chemical: ${c}`);
  }
  for (const w of CHEMICAL_WORDS_KN) if (text.includes(w)) problems.push(`names a chemical (Kannada): ${w}`);

  if (/₹|\brs\.?\s*\d|\brupees?\b|\binr\b|ರೂ/i.test(text)) problems.push("money");
  // A dose: a number with a unit, e.g. "2 ml", "10 kg per acre", "5 ಗ್ರಾಂ".
  if (/\d+(\.\d+)?\s*(ml|mls|millilitre|milliliter|g|gm|gms|gram|grams|kg|kgs|kilo|kilogram|litre|liter|litres|liters|lit|l|ppm|tonnes?|quintals?|bags?)\b/i.test(text)) problems.push("dose or amount");
  if (/\d+(\.\d+)?\s*(ಮಿ\.?\s*ಲೀ|ಮಿಲಿ|ಗ್ರಾಂ|ಕೆಜಿ|ಕೆ\.ಜಿ|ಕಿಲೋ|ಲೀಟರ್|ಚೀಲ|ಕ್ವಿಂಟಾಲ್)/.test(text)) problems.push("dose or amount (Kannada)");
  if (/\bper\s+(acre|hectare|ha|litre|liter|plant|tank)\b|\/\s*(acre|ha|l|litre|liter)\b/i.test(text) && /\d/.test(text)) problems.push("amount per area");
  // Dates and deadlines.
  if (new RegExp(`\\b\\d{1,2}(st|nd|rd|th)?\\s+(${MONTHS})\\b|\\b(${MONTHS})\\s+\\d{1,2}\\b`, "i").test(text)) problems.push("date");
  if (/\b(19|20)\d\d\b/.test(text) || /\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/.test(text)) problems.push("date or year");
  // Phone numbers and web addresses (only the region's own helplines come from us).
  if (/\d[\d\s-]{6,}\d/.test(text)) problems.push("phone number");
  if (/https?:\/\/|www\.|\.(com|in|org|gov)\b/i.test(text)) problems.push("web address");
  return [...new Set(problems)];
}

export function renderAdvice(kb: Knowledge, advice: string, language: string, level: LadderLevel = "L6"): Answer {
  const note = msg(kb, "ai_note", language);
  const phones = kb.region.helplines.map((h) => h.number);
  return {
    language,
    level,
    title: msg(kb, "ai_title", language),
    sections: [{ items: [advice.trim()] }, { style: "warning", items: [note] }],
    spoken: fitSpoken([forSpeech(advice.trim(), language, phones)], "", forSpeech(msg(kb, "ai_note_spoken", language), language, phones)),
    sources: [
      {
        card_type: "ai",
        card_id: "AI-GENERAL",
        version: 0,
        source_name: language === "kn" ? "ಸರ್ವಂ ಎಐ ಸಾಮಾನ್ಯ ಸಲಹೆ (ತಜ್ಞರು ಪರಿಶೀಲಿಸಿಲ್ಲ)" : "Sarvam AI general advice (not checked by experts)",
        last_verified: null,
      },
    ],
    buttons: [],
    escalated: false,
    rule: "ai_general_advice",
    allowed_chemicals: [],
    chemical_advice: false,
    trace: [],
  };
}
