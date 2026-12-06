"use server";

import path from "node:path";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/db/admin-auth";
import { loadContent } from "@/lib/db/content";
import { importContent, type ImportReport } from "@/lib/db/import";

export type ImportState = { report: ImportReport | null; error: string | null };

/** Checks the files again, then loads them into the database as drafts (see lib/db/import.ts). */
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- useActionState passes the previous state first
export async function runImport(_prev: ImportState): Promise<ImportState> {
  const { supabase, user, email } = await requireAdmin();
  try {
    const pack = loadContent(path.join(process.cwd(), "content"));
    const report = await importContent(supabase, pack, {
      note: `Imported from content/ files by ${email}`,
      actor: { id: user.id, email },
    });
    revalidatePath("/admin", "layout");
    return { report, error: null };
  } catch (err) {
    return { report: null, error: (err as Error).message };
  }
}
