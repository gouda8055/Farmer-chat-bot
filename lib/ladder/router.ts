/**
 * L6 — the AI step. First the AI picks ONE item from the list of published
 * cards; the answer is then built from that card like any other (L3–L5) and
 * checked by the validators (L7).
 * Only when no card fits, the same reply also carries short GENERAL advice
 * (L6 general advice, see advice.ts). That advice is labelled as unchecked AI
 * advice and is thrown away if it names a chemical, a dose, money, a date or
 * a phone number, so those still come only from published cards.
 */
import type { LlmProvider } from "@/lib/providers/llm";
import { pick } from "./text";
import type { AnyItem, Knowledge } from "./types";

export type RouteResult = { id: string | null; confident: boolean; advice?: string };

const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** One line per published item: "ID | kind | English name | Kannada name | hint". */
export function catalog(kb: Knowledge): { id: string; line: string; item: AnyItem }[] {
  const lines: { id: string; line: string; item: AnyItem }[] = [];
  const both = (x: Record<string, string>) => [x.en, ...Object.entries(x).filter(([k]) => k !== "en").map(([, v]) => v)].filter(Boolean).join(" / ");
  for (const f of kb.faqs) lines.push({ id: f.id, item: f, line: `${f.id} | faq | ${both(f.body.question)} | ${f.body.paraphrases.join(", ")}` });
  for (const s of kb.schemes) lines.push({ id: s.id, item: s, line: `${s.id} | scheme | ${both(s.body.name)} | ${s.body.aliases.join(", ")} | ${short(pick(s.body.summary, "en"))}` });
  for (const d of kb.diseases) {
    const signs = d.body.symptoms.map((x) => pick(x, "en")).join("; ");
    lines.push({ id: d.id, item: d, line: `${d.id} | crop problem | ${pick(d.body.crop.name, "en")}: ${both(d.body.name)} | signs: ${short(signs, 140)}` });
  }
  for (const t of kb.trees) {
    lines.push({ id: t.id, item: t, line: `${t.id} | diagnosis questions | crop: ${t.body.crop ?? "any"} | starts with: ${(t.body.trigger.symptoms_any ?? []).join(", ")}` });
  }
  return lines;
}

const SYSTEM = `You help a farmer advisory app find the right page for a farmer's question.
The question may be in English, Kannada, or Kannada written in English letters.
You get a numbered list of pages. Choose the ONE page that answers the question.
Rules:
- Only choose an ID from the list. Never invent an ID.
- If no page clearly answers the question, choose null.
- For a crop problem, the crop in the question must match the page's crop.
- If the farmer describes signs but it could be several problems, prefer a "diagnosis questions" page for that crop.
If no page answers the question, set "id" to null and write "advice": a short, practical answer to the farmer's
question from general farming knowledge, in the language named below, at most 4 short sentences, simple words.
In "advice" NEVER:
- name any pesticide, fungicide, herbicide, weedicide, chemical, fertiliser product or brand;
- give any dose or amount per acre, per litre or per plant;
- give money amounts, subsidy amounts, dates or deadlines;
- say who is eligible for a scheme or what it pays;
- give phone numbers or web addresses; talk about politics; say this is a government service.
If the question needs any of those, give safe general steps instead and say to confirm with the local agriculture office.
If the question is not about farming, say politely that you help with farming questions.
If asked who you are or your name: you are "Raitha Mitra" (ರೈತ ಮಿತ್ರ), a farming advice assistant (not a government service).
When a page answers the question, leave "advice" empty.
If an "Earlier question" is given, the new question is a follow-up: read both together. If the earlier page
answers the follow-up, choose it again; otherwise write "advice" about the same crop and problem.
Reply with JSON only, no other words: {"id": "<ID or null>", "confident": true or false, "advice": "<text or empty>"}`;

/** Pulls {"id": …, "confident": …} out of the model's reply. */
export function parseRoute(reply: string): RouteResult | null {
  const cleaned = reply.replace(/<think>[\s\S]*?<\/think>/g, "");
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const j = JSON.parse(cleaned.slice(start, end + 1)) as { id?: unknown; confident?: unknown; advice?: unknown };
    const id = typeof j.id === "string" && j.id.trim() && j.id !== "null" ? j.id.trim() : null;
    const advice = typeof j.advice === "string" && j.advice.trim() ? j.advice.trim() : undefined;
    return advice ? { id, confident: j.confident === true, advice } : { id, confident: j.confident === true };
  } catch {
    return null;
  }
}

export async function routeWithAi(
  llm: LlmProvider,
  kb: Knowledge,
  question: string,
  hints: { crops: string[]; language?: string; previous?: { question: string; page: string | null } },
): Promise<{ item: AnyItem | null; note: string; advice?: string }> {
  const list = catalog(kb);
  if (list.length === 0) return { item: null, note: "no published pages to choose from" };
  const user = [
    hints.previous ? `Earlier question: ${hints.previous.question}` : "",
    hints.previous?.page ? `Page shown for the earlier question: ${hints.previous.page}` : "",
    `Question: ${question}`,
    hints.crops.length ? `Crop mentioned: ${hints.crops.join(", ")}` : "",
    `Language for "advice": ${hints.language === "kn" ? "Kannada (in Kannada script)" : "English"}`,
    "Pages:",
    ...list.map((l) => l.line),
  ]
    .filter(Boolean)
    .join("\n");
  const reply = await llm.complete([
    { role: "system", content: SYSTEM },
    { role: "user", content: user },
  ]);
  const route = parseRoute(reply);
  if (!route) return { item: null, note: "AI reply was not valid JSON" };
  const advice = route.advice;
  if (!route.id) return { item: null, note: advice ? "AI found no matching page; wrote general advice" : "AI found no matching page", advice };
  if (!route.confident) return { item: null, note: `AI was not confident (${route.id})`, advice };
  const hit = list.find((l) => l.id === route.id);
  if (!hit) return { item: null, note: `AI chose an ID that is not published: ${route.id}`, advice };
  if (hit.item.type === "disease" && hints.crops.length > 0) {
    const crop = hit.item.body.crop.id;
    if (crop !== "any" && !hints.crops.includes(crop)) return { item: null, note: `AI chose ${hit.id} but the crop does not match`, advice };
  }
  return { item: hit.item, note: `AI chose ${hit.id}` };
}
