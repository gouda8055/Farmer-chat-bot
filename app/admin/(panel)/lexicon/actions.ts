"use server";

import { revalidatePath } from "next/cache";
import type { RecordResult } from "@/app/admin/_components/RecordEditor";
import { requireAdmin } from "@/lib/db/admin-auth";
import { LexiconForm, formatIssues, lexiconCanonical, lexiconKind } from "@/lib/db/schemas";

export async function saveLexiconEntry(id: string | null, value: unknown): Promise<RecordResult> {
  const { supabase } = await requireAdmin();
  const parsed = LexiconForm.safeParse(value);
  if (!parsed.success) return { ok: false, errors: formatIssues(parsed.error) };
  const { region_code, ...entry } = parsed.data;
  const { data: region } = await supabase.from("regions").select("languages, config").eq("code", region_code).maybeSingle();
  if (!region) return { ok: false, errors: [{ path: "region_code", message: `No region "${region_code}"` }] };
  const packLangs = (region.config?.languages ?? []) as { code: string; default?: boolean }[];
  const language = packLangs.find((l) => l.default)?.code ?? (region.languages as string[])[0];
  const row = {
    region_code,
    language,
    term: entry.term.trim(),
    canonical: lexiconCanonical(entry),
    kind: lexiconKind(entry),
    notes: entry.note,
    script: entry.script,
    body: entry,
  };
  const { error } = id ? await supabase.from("lexicon").update(row).eq("id", id) : await supabase.from("lexicon").insert(row);
  if (error) {
    const dup = /duplicate/.test(error.message);
    return { ok: false, errors: [{ path: dup ? "term" : "", message: dup ? "This word already has this meaning." : error.message }] };
  }
  revalidatePath("/admin/lexicon");
  return { ok: true };
}

export async function deleteLexiconEntry(id: string): Promise<RecordResult> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("lexicon").delete().eq("id", id);
  if (error) return { ok: false, errors: [{ path: "", message: error.message }] };
  revalidatePath("/admin/lexicon");
  return { ok: true };
}
