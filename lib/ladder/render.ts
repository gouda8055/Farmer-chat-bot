/**
 * Turns a published card into an answer. Every fact shown is copied from the
 * card; the only words added are fixed headings and safety sentences.
 * Chemicals are shown only when checkChemical allows them (safety rule 2);
 * any card text naming another chemical is left out.
 */
import { checkChemical, sameIngredient } from "./pesticide-check";
import { msg } from "./messages";
import { firstSentences, fitSpoken, forSpeech } from "./spoken";
import { normalise, pick, tokens } from "./text";
import { knownChemicals, mentionsChemical } from "./understand";
import type {
  Answer,
  AnswerSource,
  AnyItem,
  Choice,
  DiseaseItem,
  FaqItem,
  Knowledge,
  LadderLevel,
  SchemeItem,
  Section,
  TreeItem,
} from "./types";

export function sourceOf(kb: Knowledge, item: AnyItem): AnswerSource {
  const ids = "sources" in item.body ? (item.body.sources as string[]) : [];
  const names = ids.map((id) => kb.sources.get(id) ?? id);
  return {
    card_type: item.type,
    card_id: item.id,
    version: item.version,
    source_name: names.join("; ") || "Reviewed by the content team",
    last_verified: item.last_verified,
  };
}

export function phones(kb: Knowledge): string[] {
  return kb.region.helplines.map((h) => h.number);
}

function base(kb: Knowledge, language: string, level: LadderLevel, title: string): Answer {
  return {
    language,
    level,
    title,
    sections: [],
    spoken: "",
    sources: [],
    buttons: [],
    escalated: false,
    allowed_chemicals: [],
    chemical_advice: false,
    trace: [],
  };
}

/** Chemicals in the registry that are banned everywhere (naming them in a warning is fine). */
function bannedEverywhere(kb: Knowledge): string[] {
  return kb.registry.filter((e) => e.status === "banned" || e.status === "draft_banned").map((e) => e.ingredient);
}

/** Removes texts that name a chemical not in `allowed`. */
function withoutOtherChemicals(kb: Knowledge, texts: readonly string[], allowed: readonly string[]): string[] {
  const forbidden = knownChemicals(kb).filter((c) => !allowed.some((a) => a === c));
  return texts.filter((t) => {
    const tk = tokens(normalise(t));
    return !forbidden.some((c) => mentionsChemical(tk, c));
  });
}

// ---------- FAQ ----------

export function renderFaq(kb: Knowledge, item: FaqItem, language: string, level: LadderLevel): Answer {
  const b = item.body;
  const a = base(kb, language, level, pick(b.question, language));
  const text = pick(b.answer, language);
  a.sections = [{ items: [text] }];
  a.spoken = fitSpoken([b.answer_spoken?.[language] ?? forSpeech(text, language, phones(kb))], msg(kb, "more_on_screen", language));
  const linked = b.card_ids
    .map((id) => kb.schemes.find((s) => s.id === id) ?? kb.diseases.find((d) => d.id === id))
    .filter((x): x is SchemeItem | DiseaseItem => !!x);
  a.sources = [sourceOf(kb, item), ...linked.map((c) => sourceOf(kb, c))];
  a.buttons = linked.map((c) => ({
    label: pick(c.body.name, language),
    choice: { kind: "card", card_type: c.type, card_id: c.id } satisfies Choice,
  }));
  // A reviewed FAQ may warn about a banned chemical by name.
  const tk = tokens(normalise(text));
  const banned = bannedEverywhere(kb);
  a.allowed_chemicals = knownChemicals(kb).filter((c) => mentionsChemical(tk, c) && banned.some((b) => sameIngredient(b, c)));
  a.matched = `faq:${item.id}`;
  return a;
}

// ---------- scheme card ----------

export function renderScheme(kb: Knowledge, item: SchemeItem, language: string, level: LadderLevel): Answer {
  const b = item.body;
  const a = base(kb, language, level, pick(b.name, language));
  const L = (x: Record<string, string>) => pick(x, language);
  const sections: Section[] = [{ items: [L(b.summary)] }];
  const statusNote = b.scheme_status !== "active" ? msg(kb, "scheme_not_active", language, { status: b.scheme_status }) : "";
  if (statusNote) sections.push({ heading: msg(kb, "h_status", language), items: [statusNote], style: "warning" });
  const add = (key: Parameters<typeof msg>[1], items: string[], style?: Section["style"]) => {
    if (items.length) sections.push({ heading: msg(kb, key, language), items, ...(style ? { style } : {}) });
  };
  add("h_benefits", b.benefits.map((x) => L(x.text)), "highlight");
  add("h_eligibility", b.eligibility.map(L));
  add("h_documents", b.documents.map(L), "chips");
  add("h_apply", [...b.how_to_apply.map(L), ...(b.portal_url ? [b.portal_url] : [])], "steps");
  if (b.helpline) add("h_helpline", [b.helpline]);
  a.sections = sections;
  a.spoken = fitSpoken(
    [L(b.name) + ".", forSpeech(firstSentences(L(b.summary)), language, phones(kb)), statusNote],
    msg(kb, "more_on_screen", language),
  );
  a.sources = [sourceOf(kb, item)];
  a.matched = `card:${item.id}`;
  return a;
}

// ---------- disease / pest card ----------

export function renderDisease(kb: Knowledge, item: DiseaseItem, language: string, level: LadderLevel): Answer {
  const b = item.body;
  const L = (x: Record<string, string>) => pick(x, language);
  const a = base(kb, language, level, `${L(b.name)} — ${L(b.crop.name)}`);

  const allowedChems = b.ipm.chemical.filter(
    (c) => checkChemical(kb.registry, c, { crop_id: b.crop.id, card_id: item.id, region_code: item.region_code, do_not: b.do_not }).allowed,
  );
  const allowed = allowedChems.map((c) => c.ingredient);
  const clean = (texts: string[]) => withoutOtherChemicals(kb, texts, allowed);

  const sections: Section[] = [];
  const summary = clean([L(b.summary)]);
  if (summary.length) sections.push({ items: summary });
  const signs = clean(b.symptoms.map(L)).slice(0, 4);
  if (signs.length) sections.push({ heading: msg(kb, "h_symptoms", language), items: signs });
  if (b.etl) {
    const etl = clean([L(b.etl.text)]);
    if (etl.length) sections.push({ heading: msg(kb, "h_threshold", language), items: etl });
  }
  const practices = clean(
    [...b.ipm.cultural, ...b.ipm.mechanical, ...b.ipm.biological].map((p) => (p.dose_text ? `${L(p.text)} (${p.dose_text})` : L(p.text))),
  ).slice(0, 6);
  if (practices.length) sections.push({ heading: msg(kb, "h_do", language), items: practices, style: "steps" });
  if (b.resistant_varieties.length) sections.push({ heading: msg(kb, "h_varieties", language), items: b.resistant_varieties, style: "chips" });
  if (allowedChems.length) {
    sections.push({
      heading: msg(kb, "h_chemical", language),
      items: allowedChems.map((c) => [`${c.active}: ${c.dose_text}`, c.phi_text ? `(${c.phi_text})` : ""].filter(Boolean).join(" ")),
    });
  } else if (b.ipm.chemical.length) {
    sections.push({ items: [msg(kb, "h_no_chemical", language)] });
  }
  const expert = clean(b.escalate_if);
  if (expert.length) sections.push({ heading: msg(kb, "h_expert", language), items: expert });
  if (allowedChems.length) sections.push({ items: [msg(kb, "safety", language)], style: "warning" });

  a.sections = sections;
  a.allowed_chemicals = allowed;
  a.chemical_advice = allowed.length > 0;
  a.spoken = fitSpoken(
    [forSpeech(`${L(b.name)}.`, language), forSpeech(firstSentences(summary[0] ?? ""), language, phones(kb))],
    msg(kb, "more_on_screen", language),
    allowed.length ? msg(kb, "safety_spoken", language) : "",
  );
  a.sources = [sourceOf(kb, item)];
  a.matched = `card:${item.id}`;
  return a;
}

// ---------- decision tree question ----------

export function renderTreeNode(kb: Knowledge, tree: TreeItem, nodeId: string | null, language: string, level: LadderLevel): Answer | null {
  const node = nodeId ? tree.body.nodes.find((n) => n.id === nodeId) : tree.body.nodes[0];
  if (!node) return null;
  const a = base(kb, language, level, pick(node.question, language));
  a.buttons = node.options.map((o) => ({ label: pick(o.label, language), choice: { kind: "tree", tree_id: tree.id, next: o.next } }));
  a.spoken = fitSpoken([a.title, a.buttons.map((x) => x.label).join(", ") + "?"], "");
  a.sources = [sourceOf(kb, tree)];
  a.matched = `tree:${tree.id}`;
  return a;
}

/**
 * Asks which crop has the problem. Uses a published "which crop?" tree when
 * there is one (unless the farmer just said "other"), else crop buttons.
 */
export function renderCropPicker(kb: Knowledge, language: string, useTree = true): Answer | null {
  const general = useTree ? kb.trees.find((t) => !(t.body.trigger.crop ?? t.body.crop)) : undefined;
  if (general) return renderTreeNode(kb, general, null, language, "L5");
  const crops = [
    ...new Set([
      ...kb.trees.map((t) => t.body.trigger.crop ?? t.body.crop),
      ...kb.diseases.map((d) => d.body.crop.id),
    ]),
  ].filter((c): c is string => !!c && c !== "any");
  if (crops.length === 0) return null;
  const a = base(kb, language, "L5", msg(kb, "pick_crop", language));
  a.buttons = crops.map((id) => {
    const crop = kb.crops.find((c) => c.id === id) ?? kb.diseases.find((d) => d.body.crop.id === id)?.body.crop;
    return { label: crop ? pick(crop.name, language) : id, choice: { kind: "tree", tree_id: null, next: `set_crop:${id}` } };
  });
  a.spoken = fitSpoken([forSpeech(a.title, language)], "");
  return a;
}

/** Buttons for the published problems of one crop (when it has no question tree). */
export function renderProblemPicker(kb: Knowledge, crop: string, language: string): Answer | null {
  const cards = kb.diseases.filter((d) => d.body.crop.id === crop);
  if (cards.length === 0) return null;
  const a = base(kb, language, "L5", pick(cards[0].body.crop.name, language));
  a.buttons = cards.map((d) => ({ label: pick(d.body.name, language), choice: { kind: "card", card_type: "disease", card_id: d.id } }));
  a.spoken = fitSpoken([forSpeech(a.title, language)], "");
  return a;
}

/** Buttons for every published scheme. */
export function renderSchemePicker(kb: Knowledge, language: string): Answer | null {
  if (kb.schemes.length === 0) return null;
  const a = base(kb, language, "L2", msg(kb, "pick_scheme", language));
  a.buttons = kb.schemes.slice(0, 12).map((s) => ({ label: pick(s.body.name, language), choice: { kind: "card", card_type: "scheme", card_id: s.id } }));
  a.spoken = a.title;
  return a;
}

// ---------- fixed answers (rules and escalation) ----------

export function renderFixed(
  kb: Knowledge,
  language: string,
  level: LadderLevel,
  titleKey: Parameters<typeof msg>[1],
  bodyKey: Parameters<typeof msg>[1],
  vars: Record<string, string> = {},
): Answer {
  const a = base(kb, language, level, msg(kb, titleKey, language, vars));
  const text = msg(kb, bodyKey, language, vars);
  a.sections = [{ items: [text] }];
  a.spoken = fitSpoken([forSpeech(text, language, phones(kb))], "");
  return a;
}
