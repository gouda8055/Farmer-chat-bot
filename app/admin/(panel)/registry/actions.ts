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
  const { data: source } = await supabase.from("sources").select("title, url").eq("id", e.order_ref).maybeSingle();
  if (!source) return { ok: false, errors: [{ path: "order_ref", message: `No source with ID "${e.order_ref}"` }] };
  const row = {
    ref: e.registry_id,
    active_ingredient: e.ingredient,
    status: e.status,
    region_code: e.region_code,
    source_title: source.title,
    source_url: source.url,
    last_verified: e.cibrc_checked_on,
    notes: e.note,
    body: e,
  };
  const { error } = id
    ? await supabase.from("pesticide_registry").update(row).eq("id", id)
    : await supabase.from("pesticide_registry").insert(row);
  if (error) {
    const dup = /ref_key|duplicate/.test(error.message);
    return { ok: false, errors: [{ path: dup ? "registry_id" : "", message: dup ? "Another entry already uses this registry ID." : error.message }] };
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
