import Link from "next/link";
import RecordEditor from "@/app/admin/_components/RecordEditor";
import { formSchema, loadRegions } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import { LexiconForm } from "@/lib/db/schemas";
import { deleteLexiconEntry, saveLexiconEntry } from "./actions";

type Row = {
  id: string;
  region_code: string;
  language: string;
  term: string;
  canonical: string;
  kind: string;
  notes: string | null;
  body: Record<string, unknown>;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function LexiconPage({ searchParams }: PageProps<"/admin/lexicon">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const edit = one(sp.edit);
  const q = one(sp.q).trim();
  const region = one(sp.region);
  const language = one(sp.language);
  const regions = (await loadRegions(supabase)).filter((r) => r.code !== "*");
  const allLanguages = [...new Map(regions.flatMap((r) => r.languages).map((l) => [l.code, l])).values()];

  let query = supabase.from("lexicon").select("*").order("canonical").order("term").limit(1000);
  if (q) {
    const safe = q.replace(/[%,()]/g, "");
    query = query.or(`term.ilike.%${safe}%,canonical.ilike.%${safe}%`);
  }
  if (region) query = query.eq("region_code", region);
  if (language) query = query.eq("language", language);
  const { data, error } = await query;
  const rows = (data ?? []) as Row[];
  const schema = formSchema(LexiconForm);

  let editor: React.ReactNode = null;
  if (edit === "new") {
    editor = (
      <RecordEditor
        title="New lexicon entry"
        schema={schema}
        initialValue={{ region_code: region || regions[0]?.code || "", term: "", script: "", standard: {}, type: "term", maps_to: {}, note: null, status: "draft" }}
        save={saveLexiconEntry.bind(null, null)}
        languages={allLanguages}
        backHref="/admin/lexicon"
      />
    );
  } else if (edit) {
    const row = rows.find((r) => r.id === edit) ?? ((await supabase.from("lexicon").select("*").eq("id", edit).maybeSingle()).data as Row | null);
    if (row) {
      const initial =
        row.body && Object.keys(row.body).length
          ? { region_code: row.region_code, ...row.body }
          : { region_code: row.region_code, term: row.term, script: "", standard: {}, type: "term", maps_to: {}, note: row.notes, status: "draft" };
      editor = (
        <RecordEditor
          title={`Edit: ${row.term}`}
          schema={schema}
          initialValue={initial}
          save={saveLexiconEntry.bind(null, row.id)}
          languages={allLanguages}
          remove={deleteLexiconEntry.bind(null, row.id)}
          backHref="/admin/lexicon"
        />
      );
    }
  }

  const select = "h-12 rounded-xl border-2 border-stone-400 bg-white px-3";
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="mr-auto text-3xl font-bold">Lexicon</h1>
        <Link href="/admin/lexicon?edit=new" className="rounded-xl bg-green-800 px-4 py-3 font-bold text-white hover:bg-green-900">
          + Add word
        </Link>
      </div>
      <p className="text-lg text-stone-700">
        Words farmers actually say (including local names and common mis-hearings), mapped to the standard ID the bot uses.
      </p>
      {editor}
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-2xl bg-white p-4">
        <label className="flex flex-col gap-1 font-semibold">
          Search
          <input name="q" defaultValue={q} placeholder="word or ID" className="h-12 rounded-xl border-2 border-stone-400 px-3" />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Region
          <select name="region" defaultValue={region} className={select}>
            <option value="">All</option>
            {regions.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Language
          <select name="language" defaultValue={language} className={select}>
            <option value="">All</option>
            {allLanguages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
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
              <th className="p-3">Word</th>
              <th className="p-3">Means (ID)</th>
              <th className="p-3">Kind</th>
              <th className="p-3">Language</th>
              <th className="p-3">Region</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-stone-200">
                <td className="p-3 text-xl font-semibold" lang={r.language}>
                  {r.term}
                </td>
                <td className="p-3">
                  {r.canonical}
                  {typeof r.body?.standard === "object" && r.body.standard && (
                    <span className="block text-base text-stone-600">
                      {Object.values(r.body.standard as Record<string, string>).join(" / ")}
                    </span>
                  )}
                </td>
                <td className="p-3">{r.kind}</td>
                <td className="p-3">{r.language}</td>
                <td className="p-3">{r.region_code}</td>
                <td className="p-3">
                  <Link href={`/admin/lexicon?edit=${r.id}`} className="font-semibold underline">
                    Edit
                  </Link>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="p-6 text-center text-stone-600">
                  No words yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
