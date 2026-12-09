/**
 * Complaint numbers look like RM-2026-458712: "RM" (Raitha Mitra), the year,
 * and six random digits. Farmers may read the number back with spaces, small
 * letters or Kannada digits, so lookups clean it up first.
 */
export const COMPLAINT_CATEGORIES = ["crop", "scheme", "market", "weather", "other"] as const;
export type ComplaintCategory = (typeof COMPLAINT_CATEGORIES)[number];

export const COMPLAINT_STATUSES = ["received", "in_review", "resolved", "closed"] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];

export const TICKET_RE = /^RM-\d{4}-\d{6}$/;

/** A new ticket number. `random` gives a number in [0, 1); pass crypto-backed randomness in production. */
export function makeTicket(year: number, random: () => number): string {
  const digits = String(Math.floor(random() * 900_000) + 100_000);
  return `RM-${year}-${digits}`;
}

/** Turns what the farmer typed ("rm 2026 ೪೫೮೭೧೨") into "RM-2026-458712", or null if it cannot be a ticket. */
export function normaliseTicket(input: string): string | null {
  const ascii = input.replace(/[೦-೯]/g, (d) => String(d.charCodeAt(0) - 0x0ce6));
  const digits = ascii.replace(/\D/g, "");
  if (digits.length !== 10) return null;
  const ticket = `RM-${digits.slice(0, 4)}-${digits.slice(4)}`;
  return TICKET_RE.test(ticket) ? ticket : null;
}
