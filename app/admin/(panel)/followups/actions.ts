"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/db/admin-auth";

const Update = z.object({
  id: z.uuid(),
  status: z.enum(["open", "in_progress", "resolved", "closed"]),
  note: z.string().trim().max(2000),
});

/** Saves the expert's status and note for one follow-up. */
export async function updateFollowUp(form: FormData): Promise<void> {
  const { supabase, user } = await requireAdmin();
  const parsed = Update.safeParse({ id: form.get("id"), status: form.get("status"), note: form.get("note") ?? "" });
  if (!parsed.success) return;
  const { id, status, note } = parsed.data;
  const done = status === "resolved" || status === "closed";
  const { error } = await supabase
    .from("escalations")
    .update({ status, resolution_note: note || null, assigned_to: user.id, resolved_at: done ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) console.error("Could not update follow-up:", error.message);
  revalidatePath("/admin/followups");
}
