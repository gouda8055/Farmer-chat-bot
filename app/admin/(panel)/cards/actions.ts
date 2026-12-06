"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/db/admin-auth";
import { addDays, todayIST } from "@/lib/admin/cards";
import { jsonDiff } from "@/lib/db/diff";
import { CARD_TYPES, CardId, CardStatus, IsoDate, formatIssues, isCardType, reviewCycleDays } from "@/lib/db/schemas";
import { findMissingTranslations } from "@/lib/db/translations";

export type Problem = { path: string; message: string };

export type SaveCardResult =
  | { ok: true; id: string; version: number; warnings: Problem[] }
  | { ok: false; errors: Problem[]; warnings: Problem[] };

export type StatusResult = { ok: true; status: string; version: number } | { ok: false; error: string };

/** "*" in the form means a shared card (stored with an empty region). */
const toRegion = (code: string): string | null => (code === "*" ? null : code);

/** Languages the card must be complete in (same rule as the database: public.required_languages). */
async function regionLanguages(
  supabase: Awaited<ReturnType<typeof requireAdmin>>["supabase"],
  regionCode: string | null,
): Promise<string[] | null> {
  if (regionCode !== null) {
    const { data } = await supabase.from("regions").select("code").eq("code", regionCode).maybeSingle();
    if (!data) return null;
  }
  const { data, error } = await supabase.rpc("required_languages", { p_region: regionCode });
  if (error) return null;
  return (data as string[] | null) ?? [];
}

function translationWarnings(body: unknown, languages: string[]): Problem[] {
  return findMissingTranslations(body, languages).flatMap((m) =>
    m.missing.map((lang) => ({ path: m.path ? `${m.path}.${lang}` : lang, message: `Missing ${lang} text` })),
  );
}

export async function saveCardAction(input: {
  type: string;
  id: string | null;
  regionCode: string;
  slug: string;
  body: unknown;
  expectedVersion: number | null;
  note: string;
}): Promise<SaveCardResult> {
  const { supabase } = await requireAdmin();
  if (!isCardType(input.type)) return { ok: false, errors: [{ path: "", message: "Unknown card type" }], warnings: [] };
  const type = input.type;

  const errors: Problem[] = [];
  const region = toRegion(input.regionCode);
  if (input.id === null) {
    const slug = CardId.safeParse(input.slug);
    if (!slug.success) errors.push({ path: "__slug", message: slug.error.issues[0].message });
  }
  const languages = await regionLanguages(supabase, region);
  if (!languages) errors.push({ path: "__region", message: "Choose a region" });

  const parsed = CARD_TYPES[type].body.safeParse(input.body);
  if (!parsed.success) errors.push(...formatIssues(parsed.error));
  const warnings = languages ? translationWarnings(input.body, languages) : [];
  if (errors.length || !parsed.success) return { ok: false, errors, warnings };

  const table = CARD_TYPES[type].table;
  let diff = [{ path: "", op: "added" as const }] as ReturnType<typeof jsonDiff>;
  if (input.id) {
    const { data: current, error } = await supabase.from(table).select("body").eq("id", input.id).maybeSingle();
    if (error || !current) return { ok: false, errors: [{ path: "", message: "Card not found" }], warnings };
    diff = jsonDiff(current.body, parsed.data);
    if (diff.length === 0) {
      return { ok: false, errors: [{ path: "", message: "Nothing has changed since the last save." }], warnings };
    }
  }

  const { data, error } = await supabase.rpc("save_card", {
    p_card_type: type,
    p_region_code: region,
    p_slug: input.slug,
    p_body: parsed.data,
    p_diff: diff,
    p_note: input.note.trim() || null,
    p_id: input.id,
    p_expected_version: input.expectedVersion,
  });
  if (error) {
    const message = /duplicate key/.test(error.message)
      ? `A ${CARD_TYPES[type].label.toLowerCase()} with this ID already exists.`
      : error.message;
    return { ok: false, errors: [{ path: input.id ? "" : "__slug", message }], warnings };
  }
  const saved = data as { id: string; version: number };
  revalidatePath("/admin/cards");
  return { ok: true, id: saved.id, version: saved.version, warnings };
}

export async function setCardStatusAction(input: {
  type: string;
  id: string;
  to: string;
  reviewer: string;
  lastVerified: string;
  expectedVersion: number;
  note: string;
}): Promise<StatusResult> {
  const { supabase } = await requireAdmin();
  if (!isCardType(input.type)) return { ok: false, error: "Unknown card type" };
  const to = CardStatus.safeParse(input.to);
  if (!to.success) return { ok: false, error: "Unknown status" };

  const { data: card } = await supabase
    .from(CARD_TYPES[input.type].table)
    .select("body, region_code")
    .eq("id", input.id)
    .maybeSingle();
  if (!card) return { ok: false, error: "Card not found" };

  let lastVerified: string | null = null;
  let nextReviewDue: string | null = null;
  if (to.data === "reviewed") {
    if (!input.reviewer.trim()) return { ok: false, error: "Type the reviewer's name." };
    const date = IsoDate.safeParse(input.lastVerified);
    if (!date.success) return { ok: false, error: "Choose the date the facts were last checked." };
    if (date.data > todayIST()) return { ok: false, error: "The last verified date cannot be in the future." };
    const languages = (await regionLanguages(supabase, card.region_code)) ?? [];
    const missing = translationWarnings(card.body, languages);
    if (missing.length) {
      return { ok: false, error: `Add the missing translations first (${missing.length} missing). Every farmer must get the full card in their language.` };
    }
    lastVerified = date.data;
    nextReviewDue = addDays(date.data, reviewCycleDays(input.type, card.body));
  }

  const { data, error } = await supabase.rpc("set_card_status", {
    p_card_type: input.type,
    p_id: input.id,
    p_status: to.data,
    p_reviewer: to.data === "reviewed" ? input.reviewer.trim() : null,
    p_last_verified: lastVerified,
    p_next_review_due: nextReviewDue,
    p_note: input.note.trim() || null,
    p_expected_version: input.expectedVersion,
  });
  if (error) return { ok: false, error: error.message };
  const result = data as { status: string; version: number };
  revalidatePath("/admin/cards");
  return { ok: true, status: result.status, version: result.version };
}
