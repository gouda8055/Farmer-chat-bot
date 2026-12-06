/**
 * L7 — last checks on every answer before the farmer sees it. If any check
 * fails, the ladder throws the answer away and escalates instead (L8).
 */
import { checkChemical, sameIngredient } from "./pesticide-check";
import { msg } from "./messages";
import { SPOKEN_LIMIT } from "./spoken";
import { normalise, tokens } from "./text";
import { knownChemicals, mentionsChemical } from "./understand";
import type { Answer, AnyItem, Knowledge } from "./types";

function publishedItem(kb: Knowledge, type: string, id: string): AnyItem | undefined {
  const lists: Record<string, AnyItem[]> = { disease: kb.diseases, scheme: kb.schemes, faq: kb.faqs, decision_tree: kb.trees };
  return lists[type]?.find((x) => x.id === id);
}

export function validateAnswer(kb: Knowledge, a: Answer): string[] {
  const problems: string[] = [];
  const allText = [a.title, ...a.sections.flatMap((s) => [s.heading ?? "", ...s.items]), ...a.buttons.map((b) => b.label), a.spoken].join(" \n ");

  // Rule 3 + 6: content answers name published cards with a check date.
  if (a.matched) {
    if (a.sources.length === 0) problems.push("no source card");
    for (const s of a.sources) {
      if (!publishedItem(kb, s.card_type, s.card_id)) problems.push(`source ${s.card_id} is not a published card`);
      if (!s.last_verified) problems.push(`source ${s.card_id} has no last-verified date`);
    }
  }

  // Rule 1 + 2: only chemicals this answer is allowed to name.
  const tk = tokens(normalise(allText));
  for (const c of knownChemicals(kb)) {
    if (mentionsChemical(tk, c) && !a.allowed_chemicals.some((x) => sameIngredient(x, c))) problems.push(`names a chemical it may not show: ${c}`);
  }
  if (a.chemical_advice) {
    const card = a.matched?.startsWith("card:") ? kb.diseases.find((d) => `card:${d.id}` === a.matched) : undefined;
    if (!card) problems.push("chemical advice without a disease card");
    else {
      for (const ing of a.allowed_chemicals) {
        const chem = card.body.ipm.chemical.find((c) => c.ingredient === ing);
        const ok =
          chem &&
          checkChemical(kb.registry, chem, { crop_id: card.body.crop.id, card_id: card.id, region_code: card.region_code, do_not: card.body.do_not })
            .allowed;
        if (!ok) problems.push(`chemical ${ing} is not approved for ${card.id}`);
      }
    }
    // Rule 4: chemical answers end with the safety line.
    const last = a.sections.at(-1)?.items.at(-1);
    if (last !== msg(kb, "safety", a.language)) problems.push("chemical answer does not end with the safety line");
  }

  // Voice rules.
  if (a.spoken.length > SPOKEN_LIMIT) problems.push(`spoken answer is ${a.spoken.length} characters (limit ${SPOKEN_LIMIT})`);
  if (/https?:\/\//.test(a.spoken)) problems.push("spoken answer contains a web address");
  if (!a.spoken.trim()) problems.push("spoken answer is empty");
  return problems;
}
