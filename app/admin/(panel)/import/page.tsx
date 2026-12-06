import path from "node:path";
import { requireAdmin } from "@/lib/db/admin-auth";
import { loadContent, readiness } from "@/lib/db/content";
import { CARD_TYPES, CARD_TYPE_KEYS, isActiveRegion } from "@/lib/db/schemas";
import ImportButton from "./ImportButton";

export default async function ImportPage() {
  await requireAdmin();
  const pack = loadContent(path.join(process.cwd(), "content"));
  const ready = readiness(pack);
  const reasons = [...ready.reasons].sort((a, b) => b[1] - a[1]);

  const counts: [string, number][] = [
    ...CARD_TYPE_KEYS.map((t) => [`${CARD_TYPES[t].label}s`, pack.cards.filter((c) => c.type === t).length] as [string, number]),
    ["Pesticide registry entries", pack.registry.length],
    ["Crops", pack.crops.length],
    ["Sources", pack.sources.length],
    ["Lexicon words", pack.lexicon.length],
    ["Test questions (kept for testing, not imported)", pack.gold.length],
  ];

  return (
    <>
      <h1 className="text-3xl font-bold">Import content</h1>
      <p className="max-w-3xl text-lg text-stone-700">
        This loads the research files in the project’s <code>content/</code> folder into the database.
        Everything arrives as a <b>draft</b>, so nothing reaches farmers until a person reviews and publishes it.
        Cards that are already reviewed, published or archived are never overwritten, and nothing is deleted.
        You can run it again whenever the files change.
      </p>

      <section className="flex flex-col gap-3 rounded-2xl bg-white p-5">
        <h2 className="text-2xl font-bold">What is in the files</h2>
        <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2">
          {counts.map(([label, n]) => (
            <li key={label}>
              <b>{n}</b> {label}
            </li>
          ))}
        </ul>
        <p>
          Regions:{" "}
          {pack.regions.map((r, i) => (
            <span key={r.code}>
              {i > 0 && ", "}
              {r.name.en ?? r.code} ({r.code}) — {isActiveRegion(r.status) ? "active" : "hidden until filled in"}
            </span>
          ))}
        </p>
      </section>

      {pack.errors.length > 0 ? (
        <section role="alert" className="flex flex-col gap-2 rounded-2xl border-2 border-red-400 bg-red-50 p-5">
          <h2 className="text-2xl font-bold text-red-900">{pack.errors.length} error(s) — fix these before importing</h2>
          <ul className="list-disc pl-6">
            {pack.errors.slice(0, 100).map((e, i) => (
              <li key={i}>
                <code>{e.file}</code>
                {e.path && <> → <code>{e.path}</code></>}: {e.message}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="rounded-2xl border-2 border-green-300 bg-green-50 p-5 text-lg">
          ✓ All files are valid.
          {pack.warnings.length > 0 && <> {pack.warnings.length} warning(s), mostly missing Kannada text that reviewers will add.</>}
        </section>
      )}

      <section className="flex flex-col gap-3 rounded-2xl bg-white p-5">
        <h2 className="text-2xl font-bold">
          Ready to publish after import: {ready.ready} of {pack.cards.length} cards
        </h2>
        <p>This is expected for fresh research. Each card shows its own list in the editor. Most common reasons:</p>
        <ul className="list-disc pl-6">
          {reasons.slice(0, 12).map(([reason, n]) => (
            <li key={reason}>
              <b>{n}</b> × {reason}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-3 rounded-2xl bg-white p-5">
        <h2 className="text-2xl font-bold">Import</h2>
        <ImportButton disabled={pack.errors.length > 0} />
      </section>

      {pack.warnings.length > 0 && (
        <details className="rounded-2xl bg-white p-5">
          <summary className="cursor-pointer text-xl font-bold">All warnings ({pack.warnings.length})</summary>
          <ul className="mt-3 list-disc pl-6">
            {pack.warnings.map((w, i) => (
              <li key={i}>
                <code>{w.file}</code>
                {w.path && <> → <code>{w.path}</code></>}: {w.message}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
