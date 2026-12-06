/**
 * Give an existing Supabase user the admin role.
 *
 *   1. Create the user first: Supabase dashboard -> Authentication -> Users ->
 *      "Add user" -> "Create new user" (email + password, tick "Auto Confirm User").
 *   2. Run:  npm run make-admin -- you@example.com
 *   3. Sign in at http://localhost:3000/admin/login
 *
 * Remove the role again with:  npm run make-admin -- you@example.com --remove
 */
import { createClient } from "@supabase/supabase-js";
import { isAdminUser } from "@/lib/admin/roles";

async function main() {
  const email = process.argv.slice(2).find((a) => !a.startsWith("--"))?.trim().toLowerCase();
  const remove = process.argv.includes("--remove");
  if (!email || !email.includes("@")) {
    throw new Error("Give the email address, e.g.  npm run make-admin -- you@example.com");
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in .env.local");

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  let user = null;
  for (let page = 1; !user; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    user = data.users.find((u) => u.email?.toLowerCase() === email) ?? null;
    if (data.users.length < 1000) break;
  }
  if (!user) {
    throw new Error(
      `No user with email ${email}. Create it first in Supabase: Authentication -> Users -> Add user (tick "Auto Confirm User").`,
    );
  }

  const app_metadata = { ...user.app_metadata };
  if (remove) delete app_metadata.role;
  else app_metadata.role = "admin";
  const { data, error } = await db.auth.admin.updateUserById(user.id, { app_metadata });
  if (error) throw new Error(error.message);

  await db.from("audit_log").insert({
    action: remove ? "admin.role_removed" : "admin.role_granted",
    entity_type: "user",
    entity_id: user.id,
    details: { email },
  });
  console.log(
    isAdminUser(data.user)
      ? `✓ ${email} is now an admin. Sign out and in again at /admin/login.`
      : `✓ ${email} is no longer an admin.`,
  );
}

main().catch((err) => {
  console.error(`✗ ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
