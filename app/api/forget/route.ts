import { NextResponse } from "next/server";
import { z } from "zod";
import { hashSessionId } from "@/lib/db/conversation";
import { supabaseService } from "@/lib/db/supabase-service";

const Body = z.object({ session_id: z.uuid() });

/**
 * "Delete my data" (DPDP Act 2023): removes this phone's conversation and
 * everything linked to it (questions, answers, ratings, expert follow-ups, IPs).
 */
export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const salt = process.env.SESSION_HASH_SALT;
  if (!salt || !process.env.SUPABASE_SERVICE_ROLE_KEY) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const { error } = await supabaseService().from("sessions").delete().eq("session_hash", hashSessionId(parsed.data.session_id, salt));
  if (error) {
    console.error("/api/forget: could not delete", error.message);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ deleted: true });
}
