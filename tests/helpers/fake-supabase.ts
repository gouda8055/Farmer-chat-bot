import type { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * A tiny stand-in for the Supabase client, backed by the PGlite test database.
 * It supports only what lib/db/import.ts uses: select + range, insert,
 * update + eq, and rpc. Queries run as whatever role the test has set
 * (use asActor around the call), so row-level security applies as in Supabase.
 */
export function fakeSupabase(db: PGlite): SupabaseClient {
  const types = new Map<string, Map<string, string>>();
  async function columnTypes(table: string) {
    if (!types.has(table)) {
      const res = await db.query<{ name: string; type: string }>(
        `select attname as name, format_type(atttypid, atttypmod) as type from pg_attribute
          where attrelid = $1::regclass and attnum > 0 and not attisdropped`,
        [`public.${table}`],
      );
      types.set(table, new Map(res.rows.map((r) => [r.name, r.type])));
    }
    return types.get(table)!;
  }
  const param = (type: string | undefined, v: unknown) =>
    v !== null && v !== undefined && (type === "jsonb" || type === "json") ? JSON.stringify(v) : v;

  async function run<T>(fn: () => Promise<T>) {
    try {
      return { data: await fn(), error: null };
    } catch (err) {
      return { data: null, error: { message: (err as Error).message } };
    }
  }

  async function write(table: string, row: Record<string, unknown>, where?: [string, unknown]) {
    const t = await columnTypes(table);
    const cols = Object.keys(row);
    const values = cols.map((c) => param(t.get(c), row[c]));
    const casts = cols.map((c, i) => `$${i + 1}::${t.get(c) ?? "text"}`);
    if (!where) {
      await db.query(`insert into public.${table} (${cols.join(", ")}) values (${casts.join(", ")})`, values);
    } else {
      const set = cols.map((c, i) => `${c} = ${casts[i]}`).join(", ");
      await db.query(`update public.${table} set ${set} where ${where[0]} = $${cols.length + 1}`, [...values, where[1]]);
    }
    return null;
  }

  const client = {
    from(table: string) {
      return {
        select(columns: string) {
          return {
            range: (from: number, to: number) =>
              run(async () => (await db.query(`select ${columns} from public.${table} order by 1 offset ${from} limit ${to - from + 1}`)).rows),
          };
        },
        insert: (row: Record<string, unknown>) => run(() => write(table, row)),
        update: (row: Record<string, unknown>) => ({
          eq: (key: string, value: unknown) => run(() => write(table, row, [key, value])),
        }),
      };
    },
    rpc(name: string, args: Record<string, unknown>) {
      return run(async () => {
        const keys = Object.keys(args);
        const res = await db.query<{ r: unknown }>(
          `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(", ")}) as r`,
          keys.map((k) => (args[k] !== null && typeof args[k] === "object" ? JSON.stringify(args[k]) : args[k])),
        );
        return res.rows[0]?.r;
      });
    },
  };
  return client as unknown as SupabaseClient;
}
