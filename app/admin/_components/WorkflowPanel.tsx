"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { allowedTransitions, STATUS_STYLE, type Transition } from "@/lib/admin/cards";
import type { CardStatus } from "@/lib/db/schemas";
import { setCardStatusAction } from "../(panel)/cards/actions";

export type PublishCheck = { label: string; ok: boolean; detail?: string };

export default function WorkflowPanel(props: {
  type: string;
  id: string;
  status: CardStatus;
  version: number;
  reviewer: string | null;
  lastVerified: string | null;
  nextReviewDue: string | null;
  overdue: boolean;
  today: string;
  checks: PublishCheck[];
}) {
  const router = useRouter();
  const [reviewer, setReviewer] = useState("");
  const [lastVerified, setLastVerified] = useState(props.today);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const blockers = props.checks.filter((c) => !c.ok);

  const run = (t: Transition) => {
    if (t.to === "archived" && !window.confirm("Archive this card? It will no longer be used in answers.")) return;
    setError(null);
    startTransition(async () => {
      const res = await setCardStatusAction({
        type: props.type,
        id: props.id,
        to: t.to,
        reviewer,
        lastVerified,
        expectedVersion: props.version,
        note,
      });
      if (!res.ok) setError(res.error);
      else {
        setNote("");
        router.refresh();
      }
    });
  };

  const transitions = allowedTransitions(props.status);
  const needsReviewer = transitions.some((t) => t.needsReviewer);
  const toneClass = {
    primary: "bg-green-800 text-white hover:bg-green-900",
    danger: "border-2 border-red-400 bg-white text-red-800 hover:bg-red-50",
    plain: "border-2 border-stone-400 bg-white text-stone-900 hover:bg-stone-100",
  };

  return (
    <section className="flex flex-col gap-4 rounded-2xl border-2 border-stone-300 bg-white p-5">
      <h2 className="text-2xl font-bold">Workflow</h2>
      <p className="text-lg">
        Status:{" "}
        <span className={`rounded-full border px-3 py-1 font-bold uppercase ${STATUS_STYLE[props.status]}`}>{props.status}</span>{" "}
        · version {props.version}
      </p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-lg">
        <dt className="font-semibold">Reviewer</dt>
        <dd>{props.reviewer ?? "—"}</dd>
        <dt className="font-semibold">Last verified</dt>
        <dd>{props.lastVerified ?? "—"}</dd>
        <dt className="font-semibold">Next review due</dt>
        <dd className={props.overdue ? "font-bold text-red-700" : undefined}>
          {props.nextReviewDue ?? "—"} {props.overdue && "(OVERDUE)"}
        </dd>
      </dl>

      {props.checks.length > 0 && (
        <div className="flex flex-col gap-1">
          <h3 className="text-lg font-bold">Before publishing</h3>
          <ul className="flex flex-col gap-1 text-lg">
            {props.checks.map((c, i) => (
              <li key={i} className={c.ok ? "text-green-800" : "font-semibold text-red-800"}>
                {c.ok ? "✓" : "✗"} {c.label}
                {c.detail && <span className="block pl-6 text-base font-normal text-stone-700">{c.detail}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {needsReviewer && (
        <div className="flex flex-col gap-3 rounded-xl bg-sky-50 p-4">
          <label className="flex flex-col gap-1 text-lg font-semibold">
            Reviewer name (required)
            <input
              className="h-12 rounded-xl border-2 border-stone-400 bg-white px-4 text-lg font-normal"
              value={reviewer}
              onChange={(e) => setReviewer(e.target.value)}
              placeholder="e.g. Dr. Kumar, UAS Dharwad"
            />
          </label>
          <label className="flex flex-col gap-1 text-lg font-semibold">
            Facts last checked against the sources on
            <input
              type="date"
              max={props.today}
              className="h-12 rounded-xl border-2 border-stone-400 bg-white px-4 text-lg font-normal"
              value={lastVerified}
              onChange={(e) => setLastVerified(e.target.value)}
            />
          </label>
        </div>
      )}

      <input
        className="h-12 rounded-xl border-2 border-stone-300 px-4 text-lg"
        placeholder="Note for the history (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />

      <div className="flex flex-col gap-3">
        {transitions.map((t) => {
          const blocked = t.to === "published" && blockers.length > 0;
          return (
            <button
              key={t.to}
              type="button"
              disabled={pending || blocked || (t.needsReviewer && !reviewer.trim())}
              onClick={() => run(t)}
              className={`h-14 rounded-xl px-6 text-xl font-bold disabled:opacity-50 ${toneClass[t.tone]}`}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-lg text-red-900">
          {error}
        </p>
      )}
    </section>
  );
}
