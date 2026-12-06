import Link from "next/link";
import { notFound } from "next/navigation";
import CardEditor from "@/app/admin/_components/CardEditor";
import WorkflowPanel, { type PublishCheck } from "@/app/admin/_components/WorkflowPanel";
import { cardTitle, isOverdue, todayIST } from "@/lib/admin/cards";
import { formSchema, loadRegions } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import type { DiffEntry } from "@/lib/db/diff";
import { CARD_TYPES, isCardType, isSample, type CardStatus, type PesticideRegistryEntry } from "@/lib/db/schemas";
import { findMissingTranslations } from "@/lib/db/translations";
import { checkChemical } from "@/lib/ladder/pesticide-check";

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
  const languages = regions.find((r) => r.code === card.region_code)?.languages.map((l) => l.code) ?? [];
  const today = todayIST();

  // Publish checks shown to the reviewer (the database enforces the same rules).
  const checks: PublishCheck[] = [];
  checks.push(
    isSample(card.body)
      ? { label: "Not a SAMPLE card", ok: false, detail: "Remove the SAMPLE warning label only after replacing all content with verified facts." }
      : { label: "Not a SAMPLE card", ok: true },
  );
  const missing = findMissingTranslations(card.body, languages);
  checks.push({
    label: "All languages filled in",
    ok: missing.length === 0,
    detail: missing.length ? `${missing.length} text field(s) missing a translation` : undefined,
  });
  if (type === "disease") {
    const { data: reg } = await supabase.from("pesticide_registry").select("*");
    const registry: PesticideRegistryEntry[] = (reg ?? []).map((r) => ({
      ref: r.ref,
      active_ingredient: r.active_ingredient,
      crop_slug: r.crop_slug,
      pest_slug: r.pest_slug,
      status: r.status,
      region_code: r.region_code,
      source: { title: r.source_title },
      last_verified: r.last_verified,
    }));
    const body = card.body as { crop?: { slug?: string }; pest_slug?: string; ipm?: { chemical?: { active_ingredient: string; registry_ref: string }[] } };
    for (const chem of body.ipm?.chemical ?? []) {
      const res = checkChemical(registry, chem, {
        crop_slug: body.crop?.slug ?? "",
        pest_slug: body.pest_slug ?? "",
        region_code: card.region_code,
      });
      checks.push({
        label: `Chemical "${chem.active_ingredient}" allowed by the registry`,
        ok: res.allowed,
        detail: res.allowed ? undefined : res.reason,
      });
    }
  }

  return (
    <>
      <Link href="/admin/cards" className="underline">
        ← Back to cards
      </Link>
      <div>
        <p className="text-base font-semibold uppercase text-stone-600">
          {CARD_TYPES[type].label} · {card.region_code} · {card.slug}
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
            card={{ id: card.id, slug: card.slug, regionCode: card.region_code, status: card.status, version: card.version }}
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
