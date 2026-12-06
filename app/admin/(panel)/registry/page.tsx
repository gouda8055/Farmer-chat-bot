import Link from "next/link";
import RecordEditor from "@/app/admin/_components/RecordEditor";
import { defaultFor } from "@/lib/admin/form";
import { formSchema } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import { PesticideRegistryEntry, PesticideStatus } from "@/lib/db/schemas";
import { deleteRegistryEntry, saveRegistryEntry } from "./actions";

type Row = {
  id: string;
  ref: string;
  active_ingredient: string;
  status: string;
  region_code: string | null;
  body: Record<string, unknown>;
};

const STATUS_COLOR: Record<string, string> = {
  approved: "bg-green-100 text-green-900",
  needs_verification: "bg-sky-100 text-sky-900",
  restricted: "bg-amber-100 text-amber-900",
  banned: "bg-red-100 text-red-900",
  draft_banned: "bg-orange-100 text-orange-900",
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function RegistryPage({ searchParams }: PageProps<"/admin/registry">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const edit = one(sp.edit);
  const q = one(sp.q).trim().toLowerCase().replace(/[%_,()]/g, "");
  const status = one(sp.status);

  let query = supabase.from("pesticide_registry").select("id, ref, active_ingredient, status, region_code, body").order("active_ingredient").limit(1000);
  if (q) query = query.or(`active_ingredient.ilike.%${q}%,ref.ilike.%${q}%`);
  if (PesticideStatus.safeParse(status).success) query = query.eq("status", status);
  const { data, error } = await query;
  const rows = (data ?? []) as Row[];
  const schema = formSchema(PesticideRegistryEntry);

  let editor: React.ReactNode = null;
  if (edit === "new") {
    const initial = { ...(defaultFor(schema) as object), status: "needs_verification", scope: "label_claims_to_check", verified: false };
    editor = <RecordEditor title="New registry entry" schema={schema} initialValue={initial} save={saveRegistryEntry.bind(null, null)} backHref="/admin/registry" />;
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
          title={`Edit: ${row.body?.active ?? row.active_ingredient} (${row.ref})`}
          schema={schema}
          initialValue={row.body && Object.keys(row.body).length ? row.body : { registry_id: row.ref, ingredient: row.active_ingredient, status: row.status }}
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
      <div className="max-w-4xl text-lg text-stone-700">
        <p>A chemical appears in an answer only if:</p>
        <ul className="list-disc pl-6">
          <li>
            its entry is <b>approved</b>, checked by a person, with the CIB&RC check date and the exact crop + card it is approved for;
          </li>
          <li>
            no <b>banned</b> or <b>draft-banned</b> entry covers the ingredient, and no <b>restricted</b> entry covers it on that crop;
          </li>
          <li>the card itself marks it as checked against the label and the Package of Practices.</li>
        </ul>
        <p className="mt-2">
          Entries marked <b>needs verification</b> come from research and are not approvals. Check the current CIB&RC “Major Uses
          of Pesticides” list before approving.
        </p>
      </div>
      {editor}
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4">
        <label className="flex flex-col gap-1 font-semibold">
          Search
          <input name="q" defaultValue={q} placeholder="ingredient or ID" className="h-12 rounded-xl border-2 border-stone-400 px-3" />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Status
          <select name="status" defaultValue={status} className="h-12 rounded-xl border-2 border-stone-400 bg-white px-3">
            <option value="">Any</option>
            {PesticideStatus.options.map((s) => (
              <option key={s} value={s}>
                {s.replace(/_/g, " ")}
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
              <th className="p-3">Chemical</th>
              <th className="p-3">Status</th>
              <th className="p-3">Applies to</th>
              <th className="p-3">Checked by a person</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const b = r.body as {
                active?: string;
                scope?: string;
                crops_withdrawn?: string[];
                approved_uses?: { crop_id: string; card_id: string }[];
                verified?: boolean;
                cibrc_checked_on?: string | null;
              };
              const appliesTo =
                r.status === "approved"
                  ? (b.approved_uses ?? []).map((u) => u.card_id).join(", ")
                  : b.scope === "crop_uses_withdrawn" && b.crops_withdrawn?.length
                    ? `withdrawn on: ${b.crops_withdrawn.join(", ")}`
                    : (b.scope ?? "all").replace(/_/g, " ");
              return (
                <tr key={r.id} className="border-b border-stone-200">
                  <td className="p-3 font-semibold">
                    {b.active ?? r.active_ingredient}
                    <span className="block text-base font-normal text-stone-500">{r.ref}</span>
                  </td>
                  <td className="p-3">
                    <span className={`rounded-full px-3 py-1 font-bold ${STATUS_COLOR[r.status] ?? ""}`}>{r.status.replace(/_/g, " ")}</span>
                  </td>
                  <td className="p-3">
                    {appliesTo}
                    {r.region_code && <span className="block text-base text-stone-500">only in {r.region_code}</span>}
                  </td>
                  <td className="p-3">{b.verified ? `Yes${b.cibrc_checked_on ? `, ${b.cibrc_checked_on}` : ""}` : "Not yet"}</td>
                  <td className="p-3">
                    <Link href={`/admin/registry?edit=${r.id}`} className="font-semibold underline">
                      Edit
                    </Link>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="p-6 text-center text-stone-600">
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
