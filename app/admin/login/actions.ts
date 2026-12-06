"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { isAdminUser } from "@/lib/db/admin-auth";
import { isSupabaseConfigured } from "@/lib/db/env";
import { supabaseServer } from "@/lib/db/supabase-server";

export type LoginState = { error: string | null; email: string };

const LoginInput = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Enter your password"),
});

export async function signIn(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim();
  if (!isSupabaseConfigured()) {
    return { email, error: "Supabase is not connected yet. Fill .env.local and restart the app." };
  }
  const parsed = LoginInput.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) return { email, error: parsed.error.issues[0].message };

  const supabase = await supabaseServer();
  const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error || !data.user) return { email, error: "Wrong email or password." };
  if (!isAdminUser(data.user)) {
    await supabase.auth.signOut();
    return { email, error: "This account is not an admin. Ask the owner to give it the admin role." };
  }
  redirect("/admin/cards");
}

export async function signOut() {
  if (isSupabaseConfigured()) {
    const supabase = await supabaseServer();
    await supabase.auth.signOut();
  }
  redirect("/admin/login");
}
