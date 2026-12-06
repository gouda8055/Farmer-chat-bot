"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { errorsByPath, labelForPath, setIn, type FormPath, type JsonSchema } from "@/lib/admin/form";
import SchemaForm, { type Language } from "./SchemaForm";

export type RecordResult = { ok: true } | { ok: false; errors: { path: string; message: string }[] };

/** Edit one row (registry entry, lexicon entry) with a form built from its Zod schema. */
export default function RecordEditor(props: {
  title: string;
  schema: JsonSchema;
  initialValue: unknown;
  save: (value: unknown) => Promise<RecordResult>;
  remove?: () => Promise<RecordResult>;
  backHref: string;
  warning?: string;
  /** Languages for text that is written in several languages. */
  languages?: Language[];
}) {
  const router = useRouter();
  const [value, setValue] = useState<unknown>(props.initialValue);
  const [errors, setErrors] = useState<{ path: string; message: string }[]>([]);
  const [pending, startTransition] = useTransition();
  const byPath = useMemo(() => errorsByPath(errors), [errors]);

  const done = (res: RecordResult) => {
    if (!res.ok) {
      setErrors(res.errors);
      window.scrollTo({ top: 0, behavior: "smooth" });
      return;
    }
    router.push(props.backHref);
    router.refresh();
  };

  return (
    <section className="flex flex-col gap-5 rounded-2xl border-2 border-green-700 bg-white p-5">
      <h2 className="text-2xl font-bold">{props.title}</h2>
      {props.warning && <p className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-lg">{props.warning}</p>}
      {errors.length > 0 && (
        <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-50 p-4 text-lg">
          <p className="font-bold text-red-900">Not saved. Please fix:</p>
          <ul className="list-disc pl-6">
            {errors.map((e, i) => (
              <li key={i}>
                {labelForPath(props.schema, e.path)}: {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      <SchemaForm
        schema={props.schema}
        value={value}
        onChange={(path: FormPath, v: unknown) => setValue((cur: unknown) => setIn(cur, path, v))}
        errors={byPath}
        languages={props.languages ?? []}
      />
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(async () => done(await props.save(value)))}
          className="h-14 rounded-xl bg-green-800 px-8 text-xl font-bold text-white hover:bg-green-900 disabled:opacity-50"
        >
          {pending ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={() => router.push(props.backHref)}
          className="h-14 rounded-xl border-2 border-stone-400 px-6 text-xl font-semibold"
        >
          Cancel
        </button>
        {props.remove && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm("Delete this entry? This is recorded in the audit log.")) {
                startTransition(async () => done(await props.remove!()));
              }
            }}
            className="ml-auto h-14 rounded-xl border-2 border-red-400 px-6 text-xl font-semibold text-red-800 hover:bg-red-50"
          >
            Delete
          </button>
        )}
      </div>
    </section>
  );
}
