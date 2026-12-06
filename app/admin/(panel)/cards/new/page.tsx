import Link from "next/link";
import CardEditor from "@/app/admin/_components/CardEditor";
import { defaultFor } from "@/lib/admin/form";
import { formSchema, loadRegions } from "@/lib/admin/server";
import { requireAdmin } from "@/lib/db/admin-auth";
import { CARD_TYPE_KEYS, CARD_TYPES, isCardType } from "@/lib/db/schemas";

export default async function NewCardPage({ searchParams }: PageProps<"/admin/cards/new">) {
  const { supabase } = await requireAdmin();
  const sp = await searchParams;
  const type = Array.isArray(sp.type) ? sp.type[0] : sp.type;

  if (!isCardType(type)) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-3xl font-bold">What kind of card?</h1>
        {CARD_TYPE_KEYS.map((t) => (
          <Link key={t} href={`/admin/cards/new?type=${t}`} className="rounded-2xl bg-white p-5 text-xl font-bold hover:bg-green-50">
            {CARD_TYPES[t].label}
          </Link>
        ))}
      </div>
    );
  }

  const regions = await loadRegions(supabase);
  const schema = formSchema(CARD_TYPES[type].body);
  if (regions.length <= 1) {
    return (
      <p className="rounded-2xl bg-amber-50 p-6 text-xl">
        No regions yet. Load the research content first on the{" "}
        <Link href="/admin/import" className="underline">
          Import content
        </Link>{" "}
        page.
      </p>
    );
  }
  return (
    <>
      <Link href="/admin/cards" className="underline">
        ← Back to cards
      </Link>
      <h1 className="text-3xl font-bold">New {CARD_TYPES[type].label.toLowerCase()}</h1>
      <p className="text-lg text-stone-700">
        Fill in every language. Copy doses, amounts, dates and eligibility word-for-word from the official source.
      </p>
      <CardEditor
        type={type}
        typeLabel={CARD_TYPES[type].label}
        schema={schema}
        initialBody={defaultFor(schema)}
        card={null}
        regions={regions}
      />
    </>
  );
}
