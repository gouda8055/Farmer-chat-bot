/**
 * Every reason a card may not be published yet, in plain words.
 * The database runs the same checks when someone presses "Publish"
 * (public.card_publish_problems in the migrations), so this list is what the
 * admin screen shows in advance; it can never let something through.
 */
import { checkChemical } from "@/lib/ladder/pesticide-check";
import type { CardStatus, CardType, NativeReview, PesticideRegistryEntry } from "./schemas";
import { isSample } from "./schemas";
import { findMissingTranslations } from "./translations";

export type PublishContext = {
  /** Languages the card must be complete in (its region's, or every active region's for shared cards). */
  languages: readonly string[];
  registry: readonly PesticideRegistryEntry[];
  /** Status of other cards, by card ID (for FAQ and tree links). Missing = card does not exist. */
  cardStatus: (id: string) => CardStatus | undefined;
  region_code: string | null;
};

type AnyBody = Record<string, unknown>;

function linkedCards(type: CardType, body: AnyBody): string[] {
  if (type === "faq") return (body.card_ids as string[] | undefined) ?? [];
  if (type === "decision_tree") {
    const nodes = (body.nodes as { options: { next: string }[] }[] | undefined) ?? [];
    return nodes.flatMap((n) => n.options.map((o) => o.next)).filter((n) => n.startsWith("card:")).map((n) => n.slice(5));
  }
  return [];
}

export function publishProblems(type: CardType, card_id: string, body: unknown, ctx: PublishContext): string[] {
  const b = (body ?? {}) as AnyBody;
  const out: string[] = [];

  if (isSample(b)) out.push("It is marked SAMPLE. Replace it with verified facts and remove the warning label.");
  if (JSON.stringify(b).includes("TODO")) out.push('It still has "TODO" placeholders. Fill them from the official source or remove them.');

  const missing = findMissingTranslations(b, [...ctx.languages]);
  if (missing.length) out.push(`${missing.length} text field(s) are missing a translation (${[...new Set(missing.flatMap((m) => m.missing))].join(", ")}).`);

  const review = (b.native_review as NativeReview | undefined) ?? [];
  const unchecked = ctx.languages.filter(
    (lang) => lang !== "en" && review.find((r) => r.language === lang)?.status !== "reviewed",
  );
  if (unchecked.length) out.push(`A native speaker has not yet checked the ${unchecked.join(", ")} text.`);

  if (type === "disease") {
    if (b.content_depth === "stub") out.push("It is only an outline (stub). Complete it from the sources and change “How complete” first.");
    const ipm = (b.ipm ?? {}) as Record<string, { needs_pop_check?: boolean }[]>;
    const unverifiedPractices = ["cultural", "mechanical", "biological"].flatMap((k) => ipm[k] ?? []).filter((p) => p.needs_pop_check);
    if (unverifiedPractices.length) out.push(`${unverifiedPractices.length} practice(s) are still marked as needing a Package of Practices check.`);
    const crop = (b.crop as { id?: string } | undefined)?.id ?? "";
    for (const chem of (b.ipm as { chemical?: Parameters<typeof checkChemical>[1][] } | undefined)?.chemical ?? []) {
      const res = checkChemical(ctx.registry, chem, {
        crop_id: crop,
        card_id,
        region_code: ctx.region_code,
        do_not: (b.do_not as string[] | undefined) ?? [],
      });
      if (!res.allowed) out.push(`Chemical blocked: ${res.reason}.`);
    }
  }

  if (type === "scheme") {
    if (b.confidence === "low") out.push("The sources are low-confidence. Check the official portal and raise the confidence first.");
    if (b.scheme_status === "uncertain") out.push("The scheme's status is uncertain. Confirm it on the official portal first.");
    const open = ((b.conflicts as { resolution?: string }[] | undefined) ?? []).filter((c) => !c.resolution?.trim());
    if (open.length) out.push(`${open.length} conflict(s) between sources are not resolved. Fix the facts, or write what the bot should say.`);
    if (((b.eligibility as unknown[] | undefined) ?? []).length === 0) out.push("“Who can apply” is empty.");
  }

  if (type === "faq" && linkedCards(type, b).length === 0 && ((b.sources as unknown[] | undefined) ?? []).length === 0) {
    out.push("It is not linked to any source card or source. Every answer must say where it comes from.");
  }

  for (const id of linkedCards(type, b)) {
    const status = ctx.cardStatus(id);
    if (status === undefined) out.push(`Linked card ${id} does not exist.`);
    else if (status !== "published") out.push(`Linked card ${id} is ${status}. Publish it first.`);
  }

  return out;
}
