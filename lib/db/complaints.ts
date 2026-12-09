import "server-only";

import { randomInt } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { makeTicket, type ComplaintCategory, type ComplaintStatus } from "@/lib/complaints/ticket";

export type ComplaintView = {
  ticket: string;
  category: ComplaintCategory;
  status: ComplaintStatus;
  created_at: string;
  reply: string | null;
  events: { status: ComplaintStatus; at: string }[];
};

const secureRandom = () => randomInt(0, 1_000_000) / 1_000_000;

/** Saves a new complaint and returns its ticket number (a new number is tried if one is taken). */
export async function createComplaint(
  db: SupabaseClient,
  input: { sessionId: string; category: ComplaintCategory; description: string; language: string; inputMode: "text" | "voice" },
  now = new Date(),
): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const ticket = makeTicket(now.getFullYear(), secureRandom);
    const { error } = await db.from("complaints").insert({
      ticket,
      session_id: input.sessionId,
      category: input.category,
      description: input.description,
      language: input.language,
      input_mode: input.inputMode,
    });
    if (!error) return ticket;
    if (error.code !== "23505") throw new Error(`Could not save the complaint: ${error.message}`);
  }
  throw new Error("Could not find a free complaint number");
}

/** What anyone with the ticket number may see: status, timeline and the team's reply. Never the description. */
export async function complaintStatus(db: SupabaseClient, ticket: string): Promise<ComplaintView | null> {
  const { data, error } = await db
    .from("complaints")
    .select("ticket, category, status, created_at, reply, complaint_events (status, created_at)")
    .eq("ticket", ticket)
    .maybeSingle();
  if (error) throw new Error(`Could not read the complaint: ${error.message}`);
  if (!data) return null;
  const row = data as unknown as Omit<ComplaintView, "events"> & { complaint_events: { status: ComplaintStatus; created_at: string }[] | null };
  const events = (row.complaint_events ?? [])
    .map((e) => ({ status: e.status, at: e.created_at }))
    .sort((a, b) => a.at.localeCompare(b.at));
  return { ticket: row.ticket, category: row.category, status: row.status, created_at: row.created_at, reply: row.reply, events };
}
