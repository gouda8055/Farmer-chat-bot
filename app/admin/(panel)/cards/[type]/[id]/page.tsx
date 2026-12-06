import Link from "next/link";
import { notFound } from "next/navigation";
import CardEditor from "@/app/admin/_components/CardEditor";
import WorkflowPanel, { type PublishCheck } from "@/app/admin/_components/WorkflowPanel";
import { cardTitle, isOverdue, todayIST } from "@/lib/admin/cards";
import { formSchema, loadRegions, loadRegistry, regionFor } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import type { DiffEntry } from "@/lib/db/diff";
import { publishProblems } from "@/lib/db/publish-checks";
import { CARD_TYPES, isCardType, type CardStatus } from "@/lib/db/schemas";

type Version = {
  version: number;
  status: CardStatus;
  note: string | null;
  diff: DiffEntry[];
  changed_by_email: string | null;
  created_at: string;
};

const show = (v: unknown) => (v === undefined ? "—" : typeof v === "string" ? v : JSON.stringify(v));

export default async function EditCardPage({ params }: PageProps<"/admin/cards/[type]/[id]">) {
  const { supabase } = await requireAdmin();
  const { type, id } = await params;
  if (!isCardType(type) || !/^[0-9a-f-]{36}$/.test(id)) notFound();

  const { data: card } = await supabase.from(CARD_TYPES[type].table).select("*").eq("id", id).maybeSingle();
  if (!card) notFound();

  const [regions, versionsRes] = await Promise.all([
    loadRegions(supabase),
    supabase
      .from("card_versions")
      .select("version, status, note, diff, changed_by_email, created_at")
      .eq("card_type", type)
      .eq("card_id", id)
      .order("version", { ascending: false })
      .limit(50),
  ]);
  const versions = (versionsRes.data ?? []) as Version[];
  const region = regionFor(regions, card.region_code);
  const languages = region?.languages.map((l) => l.code) ?? [];
  const today = todayIST();

  // Publish checks shown to the reviewer (the database runs the same checks on publish).
  const registry = type === "disease" ? await loadRegistry(supabase) : [];
  const linked = new Map<string, CardStatus>();
  if (type === "faq" || type === "decision_tree") {
    for (const t of ["disease", "scheme"] as const) {
      const { data } = await supabase.from(CARD_TYPES[t].table).select("slug, status");
      for (const r of data ?? []) linked.set(r.slug as string, r.status as CardStatus);
    }
  }
  const problems = publishProblems(type, card.slug, card.body, {
    languages,
    registry,
    cardStatus: (cardId) => linked.get(cardId),
    region_code: card.region_code,
  });
  const checks: PublishCheck[] = problems.length
    ? problems.map((p) => ({ label: p, ok: false }))
    : [{ label: "All publishing checks pass", ok: true }];

  return (
    <>
      <Link href="/admin/cards" className="underline">
        ← Back to cards
      </Link>
      <div>
        <p className="text-base font-semibold uppercase text-stone-600">
          {CARD_TYPES[type].label} · {region?.name ?? card.region_code} · {card.slug}
        </p>
        <h1 className="text-3xl font-bold">{cardTitle(type, card.body)}</h1>
        <p className="text-xl text-stone-700">{cardTitle(type, card.body, "kn")}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="order-2 lg:order-1">
          <CardEditor
            key={card.version}
            type={type}
            typeLabel={CARD_TYPES[type].label}
            schema={formSchema(CARD_TYPES[type].body)}
            initialBody={card.body}
            card={{ id: card.id, slug: card.slug, regionCode: card.region_code ?? "*", status: card.status, version: card.version }}
            regions={regions}
          />
        </div>
        <div className="order-1 flex flex-col gap-6 lg:order-2">
          <WorkflowPanel
            key={card.version}
            type={type}
            id={card.id}
            status={card.status}
            version={card.version}
            reviewer={card.reviewer}
            lastVerified={card.last_verified}
            nextReviewDue={card.next_review_due}
            overdue={isOverdue(card.next_review_due, today)}
            today={today}
            checks={checks}
          />
          <section className="flex flex-col gap-3 rounded-2xl border-2 border-stone-300 bg-white p-5">
            <h2 className="text-2xl font-bold">History</h2>
            {versions.length === 0 && <p>No history yet.</p>}
            {versions.map((v) => (
              <details key={v.version} className="rounded-xl bg-stone-50 p-3">
                <summary className="cursor-pointer text-lg">
                  <b>v{v.version}</b> · {v.status} · {new Date(v.created_at).toLocaleString("en-IN")}
                  <span className="block text-base text-stone-600">
                    {v.changed_by_email ?? "system"}
                    {v.note ? ` — ${v.note}` : ""}
                  </span>
                </summary>
                <ul className="mt-2 flex flex-col gap-1 text-base">
                  {v.diff.slice(0, 40).map((d, i) => (
                    <li key={i} className="break-words">
                      <code className="font-semibold">{d.path || "(whole card)"}</code> {d.op}
                      {d.op !== "added" && <span className="block text-red-800">− {show(d.from)}</span>}
                      {d.op !== "removed" && d.to !== undefined && <span className="block text-green-800">+ {show(d.to)}</span>}
                    </li>
                  ))}
                  {v.diff.length > 40 && <li>…and {v.diff.length - 40} more changes</li>}
                </ul>
              </details>
            ))}
          </section>
        </div>
      </div>
    </>
  );
}
