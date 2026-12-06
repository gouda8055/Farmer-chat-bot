import Link from "next/link";
import RecordEditor from "@/app/admin/_components/RecordEditor";
import { todayIST } from "@/lib/admin/cards";
import { defaultFor } from "@/lib/admin/form";
import { formSchema } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import { PesticideRegistryEntry, PesticideStatus } from "@/lib/db/schemas";
import { deleteRegistryEntry, saveRegistryEntry } from "./actions";

type Row = {
  id: string;
  ref: string;
  active_ingredient: string;
  crop_slug: string | null;
  pest_slug: string | null;
  status: string;
  formulation: string | null;
  region_code: string | null;
  source_title: string;
  source_url: string | null;
  source_page: string | null;
  last_verified: string;
  notes: string | null;
};

const STATUS_COLOR: Record<string, string> = {
  approved: "bg-green-100 text-green-900",
  restricted: "bg-amber-100 text-amber-900",
  banned: "bg-red-100 text-red-900",
  draft_banned: "bg-orange-100 text-orange-900",
};

function toEntry(r: Row) {
  return {
    ref: r.ref,
    active_ingredient: r.active_ingredient,
    crop_slug: r.crop_slug,
    pest_slug: r.pest_slug,
    status: r.status,
    ...(r.formulation ? { formulation: r.formulation } : {}),
    region_code: r.region_code,
    source: { title: r.source_title, ...(r.source_url ? { url: r.source_url } : {}), ...(r.source_page ? { page: r.source_page } : {}) },
    last_verified: r.last_verified,
    ...(r.notes ? { notes: r.notes } : {}),
  };
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function RegistryPage({ searchParams }: PageProps<"/admin/registry">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const edit = one(sp.edit);
  const q = one(sp.q).trim().toLowerCase();
  const status = one(sp.status);

  let query = supabase.from("pesticide_registry").select("*").order("active_ingredient").limit(1000);
  if (q) query = query.or(`active_ingredient.ilike.%${q.replace(/[%,()]/g, "")}%,crop_slug.ilike.%${q.replace(/[%,()]/g, "")}%,pest_slug.ilike.%${q.replace(/[%,()]/g, "")}%`);
  if (PesticideStatus.safeParse(status).success) query = query.eq("status", status);
  const { data, error } = await query;
  const rows = (data ?? []) as Row[];
  const schema = formSchema(PesticideRegistryEntry);

  let editor: React.ReactNode = null;
  if (edit === "new") {
    const initial = { ...(defaultFor(schema) as object), status: "approved", last_verified: todayIST() };
    editor = (
      <RecordEditor title="New registry entry" schema={schema} initialValue={initial} save={saveRegistryEntry.bind(null, null)} backHref="/admin/registry" />
    );
  } else if (edit) {
    const { data: row } = await supabase.from("pesticide_registry").select("*").eq("id", edit).maybeSingle();
    if (row) {
      const { data: users } = await supabase
        .from("disease_cards")
        .select("slug, status")
        .contains("body", { ipm: { chemical: [{ registry_ref: row.ref }] } });
      const published = (users ?? []).filter((u) => u.status === "published");
      editor = (
        <RecordEditor
          title={`Edit: ${row.active_ingredient} (${row.ref})`}
          schema={schema}
          initialValue={toEntry(row as Row)}
          save={saveRegistryEntry.bind(null, row.id)}
          remove={deleteRegistryEntry.bind(null, row.id)}
          backHref="/admin/registry"
          warning={
            users?.length
              ? `Used by ${users.length} card(s): ${users.map((u) => `${u.slug} (${u.status})`).join(", ")}.${published.length ? " Published cards are re-checked against the registry before every answer." : ""}`
              : undefined
          }
        />
      );
    }
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="mr-auto text-3xl font-bold">Pesticide registry</h1>
        <Link href="/admin/registry?edit=new" className="rounded-xl bg-green-800 px-4 py-3 font-bold text-white hover:bg-green-900">
          + Add entry
        </Link>
      </div>
      <p className="text-lg text-stone-700">
        A chemical appears in answers only if it has an <b>approved</b> entry for the exact crop + pest, and no
        banned / restricted / draft-banned entry covers it. Leave crop and pest empty on a ban to ban it for all crops.
      </p>
      {editor}
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4">
        <label className="flex flex-col gap-1 font-semibold">
          Search
          <input name="q" defaultValue={q} placeholder="ingredient, crop or pest" className="h-12 rounded-xl border-2 border-stone-400 px-3" />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Status
          <select name="status" defaultValue={status} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            <option value="">Any</option>
            {PesticideStatus.options.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <button className="h-12 rounded-xl bg-stone-800 px-6 font-bold text-white">Search</button>
      </form>
      {error && <p className="rounded-xl bg-red-50 p-4 text-red-900">{error.message}</p>}
      <div className="overflow-x-auto rounded-2xl bg-white">
        <table className="w-full text-left text-lg">
          <thead className="border-b-2 border-stone-300">
            <tr>
              <th className="p-3">Active ingredient</th>
              <th className="p-3">Crop / pest</th>
              <th className="p-3">Status</th>
              <th className="p-3">Region</th>
              <th className="p-3">Verified</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-stone-200">
                <td className="p-3 font-semibold">
                  {r.active_ingredient} {r.formulation && <span className="text-stone-600">{r.formulation}</span>}
                  <span className="block text-base font-normal text-stone-500">{r.ref}</span>
                </td>
                <td className="p-3">{r.crop_slug ?? "all crops"} / {r.pest_slug ?? "all pests"}</td>
                <td className="p-3">
                  <span className={`rounded-full px-3 py-1 font-bold ${STATUS_COLOR[r.status] ?? ""}`}>{r.status}</span>
                </td>
                <td className="p-3">{r.region_code ?? "India"}</td>
                <td className="p-3">{r.last_verified}</td>
                <td className="p-3">
                  <Link href={`/admin/registry?edit=${r.id}`} className="font-semibold underline">
                    Edit
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-stone-600">
                  No entries.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
