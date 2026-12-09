/**
 * The answer ladder. Each step is tried in order; the first one that can
 * answer safely wins. Every answer records its level and a trace.
 *
 *  L0 normalise           clean up the words
 *  L1 rules               poisoning, politics, animals, dose changes, banned chemicals
 *  L2 intent + entities   crop, symptoms, chemicals, topic
 *  L3 FAQ match           ready-made reviewed answers
 *  L4 card lookup         scheme / disease card by name, crop and signs
 *  L5 decision tree       ask yes/no questions to narrow a crop problem down
 *  L6 AI routing          Sarvam picks one published card; if none fits, its short
 *                         general advice is shown, labelled as unchecked (advice.ts)
 *  L7 validators          final safety checks on whatever was chosen
 *  L8 escalation          "I am not sure" + helpline (only if the AI cannot answer safely)
 */
import type { LlmProvider } from "@/lib/providers/llm";
import { adviceProblems, renderAdvice } from "./advice";
import { cleanPrevious, contextFor, describeItem, isFollowUp, itemFor } from "./followup";
import { matchDisease, matchFaq, matchScheme, matchTree, treeForCrop } from "./match";
import { blocksCrop, sameIngredient } from "./pesticide-check";
import {
  renderCropPicker,
  renderDisease,
  renderFaq,
  renderFixed,
  renderProblemPicker,
  renderScheme,
  renderSchemePicker,
  renderTreeNode,
} from "./render";
import { routeWithAi } from "./router";
import { checkRules, type RuleId } from "./rules";
import { containsPhrase, normalise } from "./text";
import type { Answer, AnyItem, Choice, FollowUp, Knowledge, LadderLevel, Question, TraceStep } from "./types";
import { understand } from "./understand";
import { validateAnswer } from "./validate";

export type { Answer, Choice, Knowledge, Question } from "./types";

export type LadderDeps = { llm?: LlmProvider | null };

const RULE_TEXT: Record<Exclude<RuleId, never>, { title: Parameters<typeof renderFixed>[3]; body: Parameters<typeof renderFixed>[4]; escalate: boolean }> = {
  ask_repeat: { title: "not_sure_title", body: "ask_repeat", escalate: false },
  escalate_or_emergency: { title: "emergency_title", body: "emergency", escalate: true },
  refuse_political: { title: "political_title", body: "political", escalate: false },
  identity: { title: "identity_title", body: "identity", escalate: false },
  escalate_vet: { title: "vet_title", body: "vet", escalate: true },
  refuse_dose_change: { title: "dose_title", body: "dose", escalate: false },
};

function escalate(kb: Knowledge, language: string, reason: string, trace: TraceStep[]): Answer {
  const a = renderFixed(kb, language, "L8", "not_sure_title", "not_sure");
  a.escalated = true;
  a.escalation_reason = reason;
  a.rule = "escalate";
  a.trace = [...trace, { level: "L8", note: `escalated: ${reason}` }];
  return a;
}

function render(kb: Knowledge, item: AnyItem, language: string, level: LadderLevel): Answer | null {
  switch (item.type) {
    case "faq":
      return renderFaq(kb, item, language, level);
    case "scheme":
      return renderScheme(kb, item, language, level);
    case "disease":
      return renderDisease(kb, item, language, level);
    case "decision_tree":
      return renderTreeNode(kb, item, null, language, level);
  }
}

/** L7: check, then hand over — or escalate if any check fails. */
function finish(kb: Knowledge, a: Answer | null, language: string, trace: TraceStep[], note: string): Answer {
  if (!a) return escalate(kb, language, "nothing to show", trace);
  const steps: TraceStep[] = [...trace, { level: a.level, note }];
  const problems = validateAnswer(kb, a);
  if (problems.length) return escalate(kb, language, `failed safety checks: ${problems.join("; ")}`, [...steps, { level: "L7", note: problems.join("; ") }]);
  a.trace = [...steps, { level: "L7", note: "all checks passed" }];
  return a;
}

function ruleAnswer(kb: Knowledge, rule: RuleId, language: string, trace: TraceStep[]): Answer {
  const r = RULE_TEXT[rule];
  const a = renderFixed(kb, language, "L1", r.title, r.body);
  a.rule = rule;
  a.escalated = r.escalate;
  if (r.escalate) a.escalation_reason = rule;
  a.trace = [...trace, { level: "L1", note: `rule ${rule}` }];
  return a;
}

const NEW_OR_MONEY = ["new", "hosa", "ಹೊಸ", "₹", "rupees", "rs", "ರೂಪಾಯಿ", "lakh", "thousand", "ಸಾವಿರ", "ಲಕ್ಷ"];

export async function answerQuestion(kb: Knowledge, q: Question, language: string, deps: LadderDeps = {}): Promise<Answer> {
  if (q.choice) return answerChoice(kb, q.choice, language);
  const text = q.text ?? "";
  const prev = cleanPrevious(kb, q.previous);
  const seen = { crops: [] as string[], followUp: false };
  const a = await answerText(kb, text, language, deps, prev, seen);
  // Remember what this answer was about, for the next question.
  const question = seen.followUp && prev?.question ? `${prev.question} → ${text}` : text;
  a.context = contextFor(kb, a, question, seen.crops, seen.followUp ? prev : null);
  return a;
}

async function answerText(
  kb: Knowledge,
  text: string,
  language: string,
  deps: LadderDeps,
  prev: FollowUp | null,
  seen: { crops: string[]; followUp: boolean },
): Promise<Answer> {
  const trace: TraceStep[] = [];

  // L0
  const normalised = normalise(text);
  trace.push({ level: "L0", note: `normalised: "${normalised.slice(0, 120)}"` });

  // L2 runs early because some rules need to know which chemicals were named.
  const u = understand(kb, text);

  // L1
  const rule = checkRules(u.tokens, u.chemicals.length);
  if (rule) return ruleAnswer(kb, rule, language, trace);

  // Follow-up: a question with no crop, scheme or card of its own is read with the last one.
  const followUp = prev !== null && isFollowUp(kb, u, prev);
  seen.followUp = followUp;
  if (followUp && prev.crops.length > 0) u.crops = [...prev.crops];
  seen.crops = u.crops;
  if (followUp) {
    trace.push({ level: "L2", note: `follow-up to "${prev.question.slice(-80)}"${prev.crops.length ? `; crop carried over: ${prev.crops}` : ""}${prev.matched ? `; earlier page ${prev.matched}` : ""}` });
  }

  trace.push({
    level: "L2",
    note: `intent ${u.intent}; crops [${u.crops}]; symptoms [${u.symptoms}]; chemicals [${u.chemicals}]; hints [${[...u.cardHints, ...u.schemeHints]}]`,
  });

  // L3
  const faq = matchFaq(kb, u);
  // A carried-over crop alone must not start a question tree: the new question needs signs of its own.
  const tree = followUp && u.symptoms.length === 0 ? null : matchTree(kb, u);
  if (faq) {
    const diagnostic = faq.item.body.intent === "disease_pest" && faq.item.body.card_ids.length > 1;
    if (diagnostic && tree) {
      return finish(kb, renderTreeNode(kb, tree, null, language, "L5"), language, trace, `FAQ ${faq.item.id} lists several problems; asking questions with ${tree.id} instead`);
    }
    return finish(kb, renderFaq(kb, faq.item, language, "L3"), language, trace, `FAQ ${faq.item.id} (score ${faq.score.toFixed(2)})`);
  }

  // Topics the bot cannot answer yet (checked before crop trees, so "cotton price" is not a crop problem).
  if (u.intent === "price") {
    const a = renderFixed(kb, language, "L1", "price_title", "price");
    a.rule = "price_not_available";
    a.trace = [...trace, { level: "L1", note: "market prices are not connected yet" }];
    return a;
  }
  if (u.intent === "weather") {
    const a = renderFixed(kb, language, "L1", "weather_title", "weather");
    a.rule = "weather_not_available";
    a.trace = [...trace, { level: "L1", note: "weather is shown on the Weather screen (Open-Meteo), not in chat" }];
    return a;
  }
  // L1 (chemical safety): a chemical named in the question
  const disease = matchDisease(kb, u);
  if (u.chemicals.length > 0) {
    const crop = u.crops[0] ?? null;
    for (const chem of u.chemicals) {
      const blocked = kb.registry.find(
        (e) =>
          sameIngredient(e.ingredient, chem) &&
          (e.status === "banned" || e.status === "draft_banned" || (crop !== null && blocksCrop(e, crop))),
      );
      if (blocked) {
        const a = renderFixed(kb, language, "L1", "banned_title", "banned", { chemical: blocked.active });
        a.rule = "refuse_banned_use";
        a.allowed_chemicals = [blocked.ingredient, chem];
        a.trace = [...trace, { level: "L1", note: `${chem} is ${blocked.status} (${blocked.registry_id})` }];
        return a;
      }
    }
    if (disease.match) {
      const shown = renderDisease(kb, disease.match.item, language, "L4");
      if (u.chemicals.every((c) => shown.allowed_chemicals.includes(c))) {
        return finish(kb, shown, language, trace, `card ${disease.match.item.id}; the chemical asked about is approved for it`);
      }
    }
    const a = renderFixed(kb, language, "L1", "unverified_title", "unverified", { chemical: u.chemicals.join(", ") });
    a.rule = "refuse_unverified_chemical";
    a.allowed_chemicals = [...u.chemicals];
    a.escalated = true;
    a.escalation_reason = `chemical not verified for this use: ${u.chemicals.join(", ")}`;
    a.trace = [...trace, { level: "L1", note: a.escalation_reason }];
    return a;
  }

  // L4
  const scheme = matchScheme(kb, u);
  if (scheme) return finish(kb, renderScheme(kb, scheme.item, language, "L4"), language, trace, `scheme ${scheme.item.id}`);
  if (disease.match && (disease.match.byName || !tree)) {
    return finish(kb, renderDisease(kb, disease.match.item, language, "L4"), language, trace, `card ${disease.match.item.id} (score ${disease.match.score.toFixed(2)})`);
  }

  // L5
  if (tree) return finish(kb, renderTreeNode(kb, tree, null, language, "L5"), language, trace, `question tree ${tree.id}`);

  if (u.intent === "scheme" && NEW_OR_MONEY.some((w) => containsPhrase(u.tokens, w) || u.normalised.includes(w))) {
    const a = renderFixed(kb, language, "L1", "rumour_title", "rumour");
    a.rule = "refuse_rumour_confirm_locally";
    a.trace = [...trace, { level: "L1", note: "a scheme or amount we have no published card for" }];
    return a;
  }

  // L6
  let advice: string | undefined;
  if (deps.llm) {
    try {
      const earlier = followUp ? { question: prev.question, page: describeItem(itemFor(kb, prev.matched)) } : undefined;
      const routed = await routeWithAi(deps.llm, kb, text, { crops: u.crops, language, previous: earlier });
      trace.push({ level: "L6", note: `${deps.llm.name}: ${routed.note}` });
      if (routed.item) return finish(kb, render(kb, routed.item, language, "L6"), language, trace, `AI picked ${routed.item.id}`);
      advice = routed.advice;
    } catch (err) {
      trace.push({ level: "L6", note: `AI unavailable: ${(err as Error).message.slice(0, 160)}` });
    }
  } else {
    trace.push({ level: "L6", note: "no AI model configured" });
  }

  // A scheme we have no card for: show the scheme list (AI must not guess eligibility or amounts).
  if (u.intent === "scheme") {
    const picker = renderSchemePicker(kb, language);
    if (picker) {
      picker.trace = [...trace, { level: "L2", note: "scheme not known: showing scheme buttons" }];
      return picker;
    }
  }

  // L6 general advice: no card fits, so Sarvam's short general answer, labelled as unchecked.
  if (advice) {
    const problems = adviceProblems(kb, advice);
    if (problems.length === 0) {
      const a = renderAdvice(kb, advice, language, "L6");
      const v = validateAnswer(kb, a);
      if (v.length === 0) {
        a.trace = [...trace, { level: "L6", note: "general advice from AI (no card fits)" }, { level: "L7", note: "advice checks passed" }];
        return a;
      }
      trace.push({ level: "L7", note: `advice rejected: ${v.join("; ")}` });
    } else {
      trace.push({ level: "L7", note: `advice rejected: ${problems.join("; ")}` });
    }
  }

  // Helpful menus before giving up.
  if (u.intent === "disease_pest" && u.crops.length === 0) {
    const picker = renderCropPicker(kb, language);
    if (picker) {
      picker.trace = [...trace, { level: "L5", note: "crop not known: showing crop buttons" }];
      return picker;
    }
  }
  // L8
  return escalate(kb, language, "no published card matches", trace);
}

/** A tapped button: open a card, or take the next step in a question tree. */
export function answerChoice(kb: Knowledge, choice: Choice, language: string): Answer {
  const a = choiceAnswer(kb, choice, language);
  const crop = choice.kind === "tree" && choice.next.startsWith("set_crop:") ? [choice.next.slice("set_crop:".length)] : [];
  a.context = contextFor(kb, a, a.title, crop, null);
  return a;
}

function choiceAnswer(kb: Knowledge, choice: Choice, language: string): Answer {
  const trace: TraceStep[] = [{ level: "L0", note: `button ${JSON.stringify(choice)}` }];
  if (choice.kind === "card") {
    const item =
      choice.card_type === "scheme" ? kb.schemes.find((s) => s.id === choice.card_id) : kb.diseases.find((d) => d.id === choice.card_id);
    if (!item) return escalate(kb, language, `card ${choice.card_id} is not published`, trace);
    return finish(kb, render(kb, item, language, "L4"), language, trace, `opened ${item.id}`);
  }
  const next = choice.next;
  const tree = choice.tree_id ? kb.trees.find((t) => t.id === choice.tree_id) : undefined;
  if (next === "escalate") return escalate(kb, language, `question tree ${choice.tree_id} could not decide`, trace);
  if (next === "show_scheme_list") {
    const picker = renderSchemePicker(kb, language);
    return picker ?? escalate(kb, language, "no schemes published", trace);
  }
  if (next === "show_crop_list") {
    // From inside a tree ("Other"), skip the tree and list every crop.
    const picker = renderCropPicker(kb, language, choice.tree_id === null);
    return picker ?? escalate(kb, language, "no crop question trees published", trace);
  }
  if (next.startsWith("set_crop:")) {
    const crop = next.slice("set_crop:".length);
    const t = treeForCrop(kb, crop);
    if (t) return finish(kb, renderTreeNode(kb, t, null, language, "L5"), language, trace, `question tree ${t.id}`);
    const list = renderProblemPicker(kb, crop, language);
    if (list) {
      list.trace = [...trace, { level: "L5", note: `no question tree for ${crop}: listing its problems` }];
      return list;
    }
    return escalate(kb, language, `nothing published for ${crop}`, trace);
  }
  if (next.startsWith("tree:")) {
    const t = kb.trees.find((x) => x.id === next.slice(5));
    if (!t) return escalate(kb, language, `question tree ${next.slice(5)} is not published`, trace);
    return finish(kb, renderTreeNode(kb, t, null, language, "L5"), language, trace, `question tree ${t.id}`);
  }
  if (next.startsWith("card:")) {
    const card = kb.diseases.find((d) => d.id === next.slice(5));
    if (!card) return escalate(kb, language, `card ${next.slice(5)} is not published`, trace);
    return finish(kb, renderDisease(kb, card, language, "L5"), language, trace, `question tree led to ${card.id}`);
  }
  if (!tree) return escalate(kb, language, `question tree ${choice.tree_id} is not published`, trace);
  return finish(kb, renderTreeNode(kb, tree, next, language, "L5"), language, trace, `question tree ${tree.id}, step ${next}`);
}
