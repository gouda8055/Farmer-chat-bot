/**
 * L6 — the AI step, kept on a short leash. The AI never writes the answer:
 * it only picks ONE item from the list of published cards (or none). The
 * answer itself is then built from that card like any other (L3–L5) and
 * checked by the validators (L7). So the AI cannot invent chemicals, doses,
 * money amounts, dates or eligibility.
 */
import type { LlmProvider } from "@/lib/providers/llm";
import { pick } from "./text";
import type { AnyItem, Knowledge } from "./types";

export type RouteResult = { id: string | null; confident: boolean };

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
Reply with JSON only, no other words: {"id": "<ID or null>", "confident": true or false}`;

/** Pulls {"id": …, "confident": …} out of the model's reply. */
export function parseRoute(reply: string): RouteResult | null {
  const cleaned = reply.replace(/<think>[\s\S]*?<\/think>/g, "");
  const m = cleaned.match(/\{[\s\S]*?\}/);
  if (!m) return null;
  try {
    const j = JSON.parse(m[0]) as { id?: unknown; confident?: unknown };
    const id = typeof j.id === "string" && j.id.trim() && j.id !== "null" ? j.id.trim() : null;
    return { id, confident: j.confident === true };
  } catch {
    return null;
  }
}

export async function routeWithAi(
  llm: LlmProvider,
  kb: Knowledge,
  question: string,
  hints: { crops: string[] },
): Promise<{ item: AnyItem | null; note: string }> {
  const list = catalog(kb);
  if (list.length === 0) return { item: null, note: "no published pages to choose from" };
  const user = [
    `Question: ${question}`,
    hints.crops.length ? `Crop mentioned: ${hints.crops.join(", ")}` : "",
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
  if (!route.id) return { item: null, note: "AI found no matching page" };
  if (!route.confident) return { item: null, note: `AI was not confident (${route.id})` };
  const hit = list.find((l) => l.id === route.id);
  if (!hit) return { item: null, note: `AI chose an ID that is not published: ${route.id}` };
  if (hit.item.type === "disease" && hints.crops.length > 0) {
    const crop = hit.item.body.crop.id;
    if (crop !== "any" && !hints.crops.includes(crop)) return { item: null, note: `AI chose ${hit.id} but the crop does not match` };
  }
  return { item: hit.item, note: `AI chose ${hit.id}` };
}
