import { NextResponse } from "next/server";
import { z } from "zod";
import { COMPLAINT_CATEGORIES, normaliseTicket } from "@/lib/complaints/ticket";
import { complaintStatus, createComplaint } from "@/lib/db/complaints";
import { hashSessionId, sessionFor } from "@/lib/db/conversation";
import { supabaseService } from "@/lib/db/supabase-service";

const NewComplaint = z.object({
  session_id: z.uuid(),
  category: z.enum(COMPLAINT_CATEGORIES),
  description: z.string().trim().min(3).max(1000),
  language: z.enum(["kn", "en"]),
  voice: z.boolean().optional(),
});

function configured() {
  return !!process.env.SESSION_HASH_SALT && !!process.env.SUPABASE_SERVICE_ROLE_KEY;
}

/** Register a problem. Returns the ticket number the farmer keeps. */
export async function POST(request: Request) {
  const parsed = NewComplaint.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  if (!configured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const { session_id, category, description, language, voice } = parsed.data;
  try {
    const db = supabaseService();
    const region = process.env.DEFAULT_REGION ?? "ka";
    const sessionId = await sessionFor(db, hashSessionId(session_id, process.env.SESSION_HASH_SALT!), region, language);
    const ticket = await createComplaint(db, { sessionId, category, description, language, inputMode: voice ? "voice" : "text" });
    return NextResponse.json({ ticket });
  } catch (e) {
    console.error("/api/complaint:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}

/** Status of one complaint, by ticket number: /api/complaint?ticket=RM-2026-458712 */
export async function GET(request: Request) {
  const ticket = normaliseTicket(new URL(request.url).searchParams.get("ticket") ?? "");
  if (!ticket) return NextResponse.json({ error: "bad_ticket" }, { status: 400 });
  if (!configured()) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  try {
    const found = await complaintStatus(supabaseService(), ticket);
    if (!found) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json(found);
  } catch (e) {
    console.error("/api/complaint:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
