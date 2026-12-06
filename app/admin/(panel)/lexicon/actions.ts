"use server";

import { revalidatePath } from "next/cache";
import type { RecordResult } from "@/app/admin/_components/RecordEditor";
import { requireAdmin } from "@/lib/db/admin-auth";
import { LexiconEntry, formatIssues } from "@/lib/db/schemas";

export async function saveLexiconEntry(id: string | null, value: unknown): Promise<RecordResult> {
  const { supabase } = await requireAdmin();
  const parsed = LexiconEntry.safeParse(value);
  if (!parsed.success) return { ok: false, errors: formatIssues(parsed.error) };
  const row = { ...parsed.data, term: parsed.data.term.trim(), notes: parsed.data.notes ?? null };
  const { error } = id
    ? await supabase.from("lexicon").update(row).eq("id", id)
    : await supabase.from("lexicon").insert(row);
  if (error) {
    const dup = /duplicate/.test(error.message);
    return { ok: false, errors: [{ path: dup ? "term" : "", message: dup ? "This word is already mapped to this ID." : error.message }] };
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
