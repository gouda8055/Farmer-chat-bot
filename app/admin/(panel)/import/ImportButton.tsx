"use client";

import { useActionState } from "react";
import { runImport, type ImportState } from "./actions";

export default function ImportButton({ disabled }: { disabled: boolean }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(runImport, { report: null, error: null });
  const report = state.report;

  return (
    <div className="flex flex-col gap-4">
      <form action={action}>
        <button
          disabled={disabled || pending}
          className="h-16 rounded-xl bg-green-800 px-8 text-xl font-bold text-white hover:bg-green-900 disabled:opacity-50"
        >
          {pending ? "Importing… (this can take a minute)" : "Import into the database"}
        </button>
      </form>

      {state.error && (
        <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-red-900">
          {state.error}
        </p>
      )}

      {report && (
        <div
          role="status"
          className={`flex flex-col gap-3 rounded-2xl border-2 p-5 ${report.ok ? "border-green-400 bg-green-50" : "border-red-400 bg-red-50"}`}
        >
          <p className="text-xl font-bold">
            {report.errors.length
              ? "Nothing was imported: the files have errors."
              : report.ok
                ? "✓ Import finished. Everything arrived as drafts."
                : "Import finished, but some items could not be saved (see below)."}
          </p>
          {Object.keys(report.tallies).length > 0 && (
            <table className="w-full max-w-2xl text-left">
              <thead>
                <tr className="border-b border-stone-300">
                  <th className="py-1 pr-3">What</th>
                  <th className="py-1 pr-3">New</th>
                  <th className="py-1 pr-3">Updated</th>
                  <th className="py-1 pr-3">Unchanged</th>
                  <th className="py-1 pr-3">Skipped</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(report.tallies).map(([what, t]) => (
                  <tr key={what} className="border-b border-stone-200">
                    <td className="py-1 pr-3 font-semibold">{what}</td>
                    <td className="py-1 pr-3">{t.created}</td>
                    <td className="py-1 pr-3">{t.updated}</td>
                    <td className="py-1 pr-3">{t.unchanged}</td>
                    <td className="py-1 pr-3">{t.skipped}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {report.notInFiles > 0 && (
            <p>
              {report.notInFiles} card(s) in the database are not in the files (for example old practice cards). They were left
              as they are; archive them in “All cards” if you don’t need them.
            </p>
          )}
          {report.skipped.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">Skipped ({report.skipped.length}) — why</summary>
              <ul className="mt-2 list-disc pl-6">
                {report.skipped.map((s, i) => (
                  <li key={i}>
                    <b>{s.what}</b>: {s.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
          {report.failed.length > 0 && (
            <ul className="list-disc pl-6 text-red-900">
              {report.failed.map((f, i) => (
                <li key={i}>
                  <b>{f.what}</b>: {f.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
