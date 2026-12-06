/**
 * The read-aloud version of an answer: short sentences, numbers in words,
 * no web addresses, at most 400 characters (voice rule).
 */

export const SPOKEN_LIMIT = 400;

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve",
  "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const KN_DIGITS = ["ಸೊನ್ನೆ", "ಒಂದು", "ಎರಡು", "ಮೂರು", "ನಾಲ್ಕು", "ಐದು", "ಆರು", "ಏಳು", "ಎಂಟು", "ಒಂಬತ್ತು"];

/** 6000 -> "six thousand"; uses the Indian system (lakh, crore). */
export function numberToWords(n: number): string {
  if (!Number.isFinite(n) || n < 0) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
  const parts: [number, string][] = [
    [10_000_000, "crore"],
    [100_000, "lakh"],
    [1000, "thousand"],
    [100, "hundred"],
  ];
  for (const [size, word] of parts) {
    if (n >= size) {
      const rest = n % size;
      return `${numberToWords(Math.floor(n / size))} ${word}${rest ? ` ${numberToWords(rest)}` : ""}`;
    }
  }
  return String(n);
}

/** Phone numbers are read digit by digit. */
export function digitsAloud(number: string, language: string): string {
  const digits = number.replace(/\D/g, "").split("").map(Number);
  return digits.map((d) => (language === "kn" ? KN_DIGITS[d] : ONES[d])).join(" ");
}

/** Make text fit for listening. `phones` are read digit by digit. */
export function forSpeech(text: string, language: string, phones: readonly string[] = []): string {
  let t = text.replace(/https?:\/\/\S+/g, "").replace(/\b[\w.-]+\.(gov|nic|in|org|com)(\.in)?\b\S*/gi, "");
  for (const p of [...phones].sort((a, b) => b.length - a.length)) {
    if (p) t = t.split(p).join(digitsAloud(p, language));
  }
  t = t.replace(/(\d)\s*[–-]\s*(\d)/g, language === "kn" ? "$1 ರಿಂದ $2" : "$1 to $2");
  if (language === "kn") {
    t = t.replace(/₹\s*([\d,]+)/g, "$1 ರೂಪಾಯಿ").replace(/(\d)\s*%/g, "$1 ಶೇಕಡ");
  } else {
    t = t
      .replace(/₹\s*([\d,]+(?:\.\d+)?)(\s*crore|\s*lakh)?/gi, (_, n: string, unit = "") => `${n}${unit} rupees`)
      .replace(/(\d)\s*%/g, "$1 percent")
      .replace(/(\d+)\.(\d+)/g, (_, a: string, b: string) => `${numberToWords(Number(a))} point ${b.split("").map((d) => ONES[Number(d)]).join(" ")}`)
      .replace(/\d[\d,]*/g, (m) => numberToWords(Number(m.replace(/,/g, ""))));
  }
  return t.replace(/[()[\]•*_#|]/g, " ").replace(/\s+/g, " ").replace(/\s+([.,!?])/g, "$1").trim();
}

/** Join sentences until the limit; adds `more` when something had to be left out. */
export function fitSpoken(parts: readonly string[], more: string, ending = ""): string {
  const end = ending ? ` ${ending}` : "";
  let out = "";
  let cut = false;
  for (const part of parts.filter(Boolean)) {
    const next = out ? `${out} ${part}` : part;
    if (next.length + end.length + more.length + 1 > SPOKEN_LIMIT) {
      cut = true;
      if (!out) out = firstSentences(part, SPOKEN_LIMIT - end.length - more.length - 2);
      break;
    }
    out = next;
  }
  if (cut) out = out ? `${out} ${more}` : more;
  out += end;
  if (out.length > SPOKEN_LIMIT) out = `${out.slice(0, SPOKEN_LIMIT - 1).replace(/\s+\S*$/, "")}…`;
  return out;
}

/** First sentence(s) of a text, up to `max` characters. */
export function firstSentences(text: string, max = 220): string {
  const sentences = text.match(/[^.!?।]+[.!?।]?/g) ?? [text];
  let out = "";
  for (const s of sentences) {
    if ((out + s).length > max && out) break;
    out += s;
  }
  return out.trim();
}
