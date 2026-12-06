"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { errorsByPath, labelForPath, setIn, type FormPath, type JsonSchema } from "@/lib/admin/form";
import { saveCardAction, type Problem } from "../(panel)/cards/actions";
import SchemaForm, { fieldId, type Language } from "./SchemaForm";

export type RegionOption = { code: string; name: string; languages: Language[] };

export default function CardEditor(props: {
  type: string;
  typeLabel: string;
  schema: JsonSchema;
  initialBody: unknown;
  card: { id: string; slug: string; regionCode: string; status: string; version: number } | null;
  regions: RegionOption[];
}) {
  const { type, schema, card } = props;
  const router = useRouter();
  const [body, setBody] = useState<unknown>(props.initialBody);
  const [savedBody, setSavedBody] = useState<string>(JSON.stringify(props.initialBody));
  const [slug, setSlug] = useState(card?.slug ?? "");
  const [regionCode, setRegionCode] = useState(card?.regionCode ?? props.regions[0]?.code ?? "");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Problem[]>([]);
  const [warnings, setWarnings] = useState<Problem[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const languages = props.regions.find((r) => r.code === regionCode)?.languages ?? [];
  const byPath = useMemo(() => errorsByPath([...errors]), [errors]);
  const dirty = JSON.stringify(body) !== savedBody;

  const onChange = (path: FormPath, value: unknown) => {
    setBody((b: unknown) => setIn(b, path, value));
    setMessage(null);
  };

  const save = () => {
    if (card && card.status !== "draft") {
      const ok = window.confirm(
        `This card is ${card.status}. Saving changes moves it back to DRAFT, so it stops being used in farmer answers until it is reviewed and published again. Continue?`,
      );
      if (!ok) return;
    }
    startTransition(async () => {
      const res = await saveCardAction({
        type,
        id: card?.id ?? null,
        regionCode,
        slug,
        body,
        expectedVersion: card?.version ?? null,
        note,
      });
      setWarnings(res.warnings);
      if (!res.ok) {
        setErrors(res.errors);
        setMessage(null);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      setErrors([]);
      setNote("");
      setSavedBody(JSON.stringify(body));
      setMessage(`Saved as version ${res.version} (draft).`);
      if (!card) router.push(`/admin/cards/${type}/${res.id}`);
      else router.refresh();
    });
  };

  const fieldErrors = errors.filter((e) => !e.path.startsWith("__"));

  return (
    <div className="flex flex-col gap-6">
      {fieldErrors.length > 0 && (
        <div role="alert" className="rounded-2xl border-2 border-red-400 bg-red-50 p-5">
          <p className="text-xl font-bold text-red-900">Not saved. Please fix {fieldErrors.length === 1 ? "this" : `these ${fieldErrors.length}`}:</p>
          <ul className="mt-2 flex flex-col gap-1 text-lg">
            {fieldErrors.map((e, i) => (
              <li key={i}>
                <a className="underline" href={`#${fieldId(e.path ? e.path.split(".").map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [])}`}>
                  {labelForPath(schema, e.path)}
                </a>
                : {e.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-5">
          <p className="text-xl font-bold text-amber-900">
            {warnings.length} translation{warnings.length === 1 ? " is" : "s are"} missing. You can save a draft, but it cannot be reviewed until they are filled.
          </p>
          <ul className="mt-2 list-disc pl-6 text-lg">
            {warnings.slice(0, 10).map((w, i) => (
              <li key={i}>{labelForPath(schema, w.path)}</li>
            ))}
            {warnings.length > 10 && <li>…and {warnings.length - 10} more</li>}
          </ul>
        </div>
      )}

      {!card && (
        <div className="flex flex-col gap-5 rounded-2xl border-2 border-green-300 bg-green-50 p-5">
          <label className="flex flex-col gap-2 text-lg font-bold">
            Region
            <span className="text-base font-normal text-stone-600">
              “Shared” cards (most disease cards and central schemes) are used in every region.
            </span>
            <select
              className="h-14 rounded-xl border-2 border-stone-400 bg-white px-4 text-lg font-normal"
              value={regionCode}
              onChange={(e) => setRegionCode(e.target.value)}
            >
              {props.regions.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.code === "*" ? r.name : `${r.name} (${r.code})`}
                </option>
              ))}
            </select>
            {byPath.__region && <span className="text-red-700">⚠ {byPath.__region[0]}</span>}
          </label>
          <label className="flex flex-col gap-2 text-lg font-bold">
            Card ID
            <span className="text-base font-normal text-stone-600">
              CAPITAL English letters, numbers and dashes, usually CROP-PROBLEM. Cannot be changed later. Example: PADDY-BLAST
            </span>
            <input
              className="h-14 rounded-xl border-2 border-stone-400 bg-white px-4 text-lg font-normal"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toUpperCase())}
            />
            {byPath.__slug && <span className="text-red-700">⚠ {byPath.__slug[0]}</span>}
          </label>
        </div>
      )}

      <SchemaForm schema={schema} value={body} onChange={onChange} errors={byPath} languages={languages} />

      <div className="sticky bottom-0 z-10 flex flex-col gap-3 rounded-t-2xl border-t-4 border-green-800 bg-white p-4 shadow-lg">
        <input
          className="h-12 rounded-xl border-2 border-stone-300 px-4 text-lg"
          placeholder="What did you change? (optional note for the history)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
        <div className="flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={save}
            disabled={pending || (!dirty && card !== null)}
            className="h-14 rounded-xl bg-green-800 px-8 text-xl font-bold text-white hover:bg-green-900 disabled:opacity-50"
          >
            {pending ? "Saving…" : card ? "Save changes" : `Create ${props.typeLabel.toLowerCase()}`}
          </button>
          {dirty && card && <span className="text-lg font-semibold text-amber-800">You have unsaved changes</span>}
          {message && <span className="text-lg font-semibold text-green-800">✓ {message}</span>}
        </div>
      </div>
    </div>
  );
}
