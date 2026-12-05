import "server-only";

import { createClient } from "@supabase/supabase-js";
import { publicSupabaseEnv } from "./env";

/**
 * Supabase client with the SERVICE ROLE key: bypasses Row Level Security.
 * Server-only (the "server-only" import makes the build fail if browser code
 * imports this file). Use only for trusted server jobs, never for admin pages.
 */
export function supabaseService() {
  const { url } = publicSupabaseEnv();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    throw new Error("SUPABASE_SERVICE_ROLE_KEY is missing in .env.local.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
