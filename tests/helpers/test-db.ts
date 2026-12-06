import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { vector } from "@electric-sql/pglite-pgvector";

export const MIGRATIONS_DIR = path.resolve(
  import.meta.dirname,
  "../../supabase/migrations",
);

/**
 * Minimal stand-in for what Supabase provides before our migrations run:
 * the anon / authenticated / service_role roles and the auth.jwt()/uid()/role()
 * helpers (driven by the request.jwt.claims setting, like the real thing),
 * plus the storage.buckets table.
 */
const SUPABASE_STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
create function auth.role() returns text language sql stable as $$
  select coalesce(auth.jwt() ->> 'role', current_user)
$$;
create schema storage;
create table storage.buckets (
  id text primary key, name text not null, public boolean default false,
  file_size_limit bigint, allowed_mime_types text[]
);
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`;

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
}

export async function createTestDb(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector, pg_trgm } });
  await db.exec(SUPABASE_STUB);
  for (const file of migrationFiles()) {
    try {
      await db.exec(readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`);
    }
  }
  await db.exec("grant usage on schema extensions to anon, authenticated, service_role;");
  return db;
}

export type Actor =
  | { role: "anon" }
  | { role: "authenticated"; admin: boolean; sub?: string; email?: string }
  | { role: "service_role" };

/** Run fn as a given Supabase role, then switch back to the owner. */
export async function asActor<T>(
  db: PGlite,
  actor: Actor,
  fn: () => Promise<T>,
): Promise<T> {
  const claims =
    actor.role === "authenticated"
      ? {
          role: "authenticated",
          sub: actor.sub ?? "00000000-0000-0000-0000-0000000000a1",
          email: actor.email ?? "person@example.com",
          app_metadata: actor.admin ? { role: "admin" } : {},
        }
      : { role: actor.role };
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(claims),
  ]);
  await db.exec(`set role ${actor.role}`);
  try {
    return await fn();
  } finally {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claims', '', false)");
  }
}
