"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { COMPLAINT_STATUSES } from "@/lib/complaints/ticket";
import { requireAdmin } from "@/lib/db/admin-auth";

const Update = z.object({
  id: z.uuid(),
  status: z.enum(COMPLAINT_STATUSES),
  reply: z.string().trim().max(1000),
  staff_note: z.string().trim().max(2000),
});

/** Saves the status, the reply the farmer sees, and the team's own note. The timeline updates itself. */
export async function updateComplaint(form: FormData): Promise<void> {
  const { supabase, user } = await requireAdmin();
  const parsed = Update.safeParse({
    id: form.get("id"),
    status: form.get("status"),
    reply: form.get("reply") ?? "",
    staff_note: form.get("staff_note") ?? "",
  });
  if (!parsed.success) return;
  const { id, status, reply, staff_note } = parsed.data;
  const { error } = await supabase
    .from("complaints")
    .update({ status, reply: reply || null, staff_note: staff_note || null, updated_by: user.id })
    .eq("id", id);
  if (error) console.error("Could not update complaint:", error.message);
  revalidatePath("/admin/complaints");
}
