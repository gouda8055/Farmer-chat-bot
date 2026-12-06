import { createHmac } from "node:crypto";

/** The browser's random id, stored only as a salted hash (never the id itself). */
export function hashSessionId(sessionId: string, salt: string): string {
  return createHmac("sha256", salt).update(sessionId).digest("hex");
}
