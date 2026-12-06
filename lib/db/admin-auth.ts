import "server-only";

import type { SupabaseClient, User } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { isSupabaseConfigured } from "./env";
import { supabaseServer } from "./supabase-server";

import { isAdminUser } from "@/lib/admin/roles";

export { isAdminUser };

export type AdminState =
  | { status: "not-configured" }
  | { status: "signed-out" }
  | { status: "not-admin"; email: string }
  | { status: "ok"; supabase: SupabaseClient; user: User; email: string };

export async function getAdminState(): Promise<AdminState> {
  // Always decide per request (never bake a login decision into a static page).
  await connection();
  if (!isSupabaseConfigured()) return { status: "not-configured" };
  const supabase = await supabaseServer();
  // getUser() asks Supabase Auth to confirm the session (safer than reading the cookie).
  const { data } = await supabase.auth.getUser();
  if (!data.user) return { status: "signed-out" };
  const email = data.user.email ?? "unknown";
  if (!isAdminUser(data.user)) return { status: "not-admin", email };
  return { status: "ok", supabase, user: data.user, email };
}

/** Use at the top of every admin page and admin server action. */
export async function requireAdmin() {
  const state = await getAdminState();
  if (state.status !== "ok") redirect("/admin/login");
  return state;
}
