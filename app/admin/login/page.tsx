import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getAdminState } from "@/lib/db/admin-auth";
import { signOut } from "./actions";
import LoginForm from "./LoginForm";

export const metadata: Metadata = { title: "Admin sign in · Farmer Advisory Bot" };

export default async function LoginPage() {
  const state = await getAdminState();
  if (state.status === "ok") redirect("/admin/cards");

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-3xl font-bold text-green-900">Content admin</h1>
      {state.status === "not-configured" ? (
        <p className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-lg">
          Supabase is not connected yet. Fill in <code>.env.local</code> (see <code>.env.example</code>) and restart{" "}
          <code>npm run dev</code>.
        </p>
      ) : (
        <>
          {state.status === "not-admin" && (
            <div className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-lg">
              Signed in as <b>{state.email}</b>, but this account is not an admin.
              <form action={signOut} className="mt-3">
                <button className="underline">Sign out</button>
              </form>
            </div>
          )}
          <LoginForm />
        </>
      )}
    </main>
  );
}
