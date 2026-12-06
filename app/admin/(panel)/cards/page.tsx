import Link from "next/link";
import { cardTitle, isOverdue, STATUS_STYLE, todayIST } from "@/lib/admin/cards";
import { loadRegions } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import { CARD_TYPE_KEYS, CARD_TYPES, CardStatus, isCardType, type CardType } from "@/lib/db/schemas";

type Row = {
  type: CardType;
  id: string;
  slug: string;
  region_code: string | null;
  status: CardStatus;
  version: number;
  reviewer: string | null;
  next_review_due: string | null;
  updated_at: string;
  body: unknown;
};

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function CardListPage({ searchParams }: PageProps<"/admin/cards">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const type = one(sp.type);
  const region = one(sp.region);
  const status = one(sp.status);
  const search = one(sp.q).trim();
  const overdueOnly = one(sp.overdue) === "1";
  const today = todayIST();
  const regions = await loadRegions(supabase);

  const types: CardType[] = isCardType(type) ? [type] : CARD_TYPE_KEYS;
  const rows: Row[] = [];
  const errors: string[] = [];
  for (const t of types) {
    let q = supabase
      .from(CARD_TYPES[t].table)
      .select("id, slug, region_code, status, version, reviewer, next_review_due, updated_at, body")
      .order("updated_at", { ascending: false })
      .limit(500);
    if (region === "*") q = q.is("region_code", null);
    else if (region) q = q.eq("region_code", region);
    if (search) q = q.ilike("slug", `%${search.replace(/[%_,()]/g, "")}%`);
    if (CardStatus.safeParse(status).success) q = q.eq("status", status);
    if (overdueOnly) q = q.lt("next_review_due", today);
    const { data, error } = await q;
    if (error) errors.push(`${CARD_TYPES[t].label}: ${error.message}`);
    for (const r of data ?? []) rows.push({ ...(r as Omit<Row, "type">), type: t });
  }
  rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at));

  const select = "h-12 rounded-xl border-2 border-stone-400 bg-white px-3 text-lg";
  return (
    <>
      <div className="flex flex-wrap items-center gap-4">
        <h1 className="mr-auto text-3xl font-bold">Cards</h1>
        {CARD_TYPE_KEYS.map((t) => (
          <Link
            key={t}
            href={`/admin/cards/new?type=${t}`}
            className="rounded-xl bg-green-800 px-4 py-3 font-bold text-white hover:bg-green-900"
          >
            + New {CARD_TYPES[t].label.toLowerCase()}
          </Link>
        ))}
      </div>

      <form className="flex flex-wrap items-end gap-4 rounded-2xl bg-white p-4" method="get">
        <label className="flex flex-col gap-1 font-semibold">
          Card ID contains
          <input name="q" defaultValue={search} placeholder="e.g. PADDY" className={select} />
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Type
          <select name="type" defaultValue={type} className={select}>
            <option value="">All types</option>
            {CARD_TYPE_KEYS.map((t) => (
              <option key={t} value={t}>
                {CARD_TYPES[t].label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Region
          <select name="region" defaultValue={region} className={select}>
            <option value="">All regions</option>
            {regions.map((r) => (
              <option key={r.code} value={r.code}>
                {r.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 font-semibold">
          Status
          <select name="status" defaultValue={status} className={select}>
            <option value="">Any status</option>
            {CardStatus.options.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="flex h-12 items-center gap-2 font-semibold">
          <input type="checkbox" name="overdue" value="1" defaultChecked={overdueOnly} className="h-6 w-6 accent-red-700" />
          Overdue review only
        </label>
        <button className="h-12 rounded-xl bg-stone-800 px-6 font-bold text-white">Apply filters</button>
        <Link href="/admin/cards" className="h-12 content-center px-2 underline">
          Clear
        </Link>
      </form>

      {errors.map((e) => (
        <p key={e} className="rounded-xl bg-red-50 p-4 text-red-900">
          {e}
        </p>
      ))}

      {rows.length === 0 ? (
        <p className="rounded-2xl bg-white p-8 text-center text-xl text-stone-600">
          No cards match. Try clearing the filters, or load the research content on the{" "}
          <Link href="/admin/import" className="underline">
            Import content
          </Link>{" "}
          page.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const overdue = isOverdue(r.next_review_due, today);
            return (
              <li key={`${r.type}-${r.id}`}>
                <Link
                  href={`/admin/cards/${r.type}/${r.id}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border-2 border-transparent bg-white p-4 hover:border-green-700"
                >
                  <span className="w-full text-xl font-bold sm:w-auto sm:flex-1">
                    {cardTitle(r.type, r.body)}
                    <span className="block text-base font-normal text-stone-600">{cardTitle(r.type, r.body, "kn")}</span>
                  </span>
                  <span className="text-base text-stone-600">
                    {r.slug} · {CARD_TYPES[r.type].label} · {r.region_code ?? "shared"} · v{r.version}
                  </span>
                  {(r.body as { content_depth?: string })?.content_depth === "stub" && (
                    <span className="rounded-full border border-stone-400 bg-stone-100 px-3 py-1 text-base font-bold text-stone-700">
                      Outline only
                    </span>
                  )}
                  <span className={`rounded-full border px-3 py-1 text-base font-bold uppercase ${STATUS_STYLE[r.status]}`}>
                    {r.status}
                  </span>
                  {overdue && (
                    <span className="rounded-full border border-red-400 bg-red-100 px-3 py-1 text-base font-bold text-red-800">
                      Review overdue
                    </span>
                  )}
                  {(r.body as { notice?: string })?.notice && (
                    <span className="rounded-full border border-orange-400 bg-orange-100 px-3 py-1 text-base font-bold text-orange-900">
                      {(r.body as { notice: string }).notice}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
