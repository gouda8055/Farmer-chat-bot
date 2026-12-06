"use server";

import { revalidatePath } from "next/cache";
import type { RecordResult } from "@/app/admin/_components/RecordEditor";
import { requireAdmin } from "@/lib/db/admin-auth";
import { PesticideRegistryEntry, formatIssues } from "@/lib/db/schemas";

export async function saveRegistryEntry(id: string | null, value: unknown): Promise<RecordResult> {
  const { supabase } = await requireAdmin();
  const parsed = PesticideRegistryEntry.safeParse(value);
  if (!parsed.success) return { ok: false, errors: formatIssues(parsed.error) };
  const e = parsed.data;
  const row = {
    ref: e.ref,
    active_ingredient: e.active_ingredient.trim().toLowerCase(),
    crop_slug: e.crop_slug,
    pest_slug: e.pest_slug,
    status: e.status,
    formulation: e.formulation ?? null,
    region_code: e.region_code,
    source_title: e.source.title,
    source_url: e.source.url ?? null,
    source_page: e.source.page ?? null,
    last_verified: e.last_verified,
    notes: e.notes ?? null,
  };
  const { error } = id
    ? await supabase.from("pesticide_registry").update(row).eq("id", id)
    : await supabase.from("pesticide_registry").insert(row);
  if (error) {
    const message = /ref_key|duplicate/.test(error.message) ? "Another entry already uses this reference ID." : error.message;
    return { ok: false, errors: [{ path: /duplicate|ref_key/.test(error.message) ? "ref" : "", message }] };
  }
  revalidatePath("/admin/registry");
  return { ok: true };
}

export async function deleteRegistryEntry(id: string): Promise<RecordResult> {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.from("pesticide_registry").delete().eq("id", id);
  if (error) return { ok: false, errors: [{ path: "", message: error.message }] };
  revalidatePath("/admin/registry");
  return { ok: true };
}
