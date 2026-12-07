import { isIP } from "node:net";

/**
 * The visitor's IP address, as Vercel reports it (first entry of
 * x-forwarded-for, else x-real-ip). Returns null when missing or not a real
 * IPv4/IPv6 address. Kept for 7 days only (testing aid, owner's decision).
 */
export function clientIp(headers: Headers): string | null {
  const candidates = [headers.get("x-forwarded-for")?.split(",")[0], headers.get("x-real-ip")];
  for (const raw of candidates) {
    const ip = raw?.trim().replace(/^\[|\]$/g, "") ?? "";
    if (ip && isIP(ip)) return ip;
  }
  return null;
}
