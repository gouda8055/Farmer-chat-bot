"use client";

/**
 * A form generated from a JSON Schema (made from our Zod schemas).
 * Large, simple controls; errors appear in red under the field they belong to.
 */
import { useState } from "react";
import {
  defaultFor,
  humanize,
  pathKey,
  schemaType,
  unwrapNullable,
  type FormPath,
  type JsonSchema,
} from "@/lib/admin/form";

export type Language = { code: string; name: string };

type Ctx = {
  languages: Language[];
  errors: Record<string, string[]>;
  set: (path: FormPath, value: unknown) => void;
};

const inputClass =
  "w-full rounded-xl border-2 border-stone-400 bg-white px-4 py-3 text-lg focus:border-green-700 focus:outline-none";
const smallButton =
  "rounded-lg border-2 border-stone-400 bg-white px-3 py-1.5 text-base font-semibold hover:bg-stone-100";
const addButton =
  "self-start rounded-xl border-2 border-dashed border-green-700 px-4 py-2 text-lg font-semibold text-green-800 hover:bg-green-50";

export function fieldId(path: FormPath) {
  return `f-${pathKey(path) || "root"}`;
}

function Errors({ path, ctx }: { path: FormPath; ctx: Ctx }) {
  const errs = ctx.errors[pathKey(path)];
  if (!errs?.length) return null;
  return (
    <ul className="mt-1 flex flex-col gap-1 text-lg font-semibold text-red-700" role="alert">
      {errs.map((e, i) => (
        <li key={i}>⚠ {e}</li>
      ))}
    </ul>
  );
}

function Label({ text, description, htmlFor }: { text: string; description?: string; htmlFor?: string }) {
  return (
    <div className="flex flex-col">
      <label htmlFor={htmlFor} className="text-lg font-bold text-stone-900">
        {text}
      </label>
      {description && <p className="text-base text-stone-600">{description}</p>}
    </div>
  );
}

export default function SchemaForm({
  schema,
  value,
  onChange,
  errors,
  languages,
}: {
  schema: JsonSchema;
  value: unknown;
  onChange: (path: FormPath, value: unknown) => void;
  errors: Record<string, string[]>;
  languages: Language[];
}) {
  const ctx: Ctx = { languages, errors, set: onChange };
  return (
    <div className="flex flex-col gap-6">
      <Errors path={[]} ctx={ctx} />
      <ObjectFields schema={schema} value={value} path={[]} ctx={ctx} />
    </div>
  );
}

function ObjectFields({ schema, value, path, ctx }: { schema: JsonSchema; value: unknown; path: FormPath; ctx: Ctx }) {
  const obj = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const required = new Set(schema.required ?? []);
  return (
    <>
      {Object.entries(schema.properties ?? {}).map(([key, child]) => (
        <Field
          key={key}
          schema={child}
          value={obj[key]}
          path={[...path, key]}
          label={humanize(key)}
          required={required.has(key)}
          ctx={ctx}
        />
      ))}
    </>
  );
}

function Field({
  schema,
  value,
  path,
  label,
  required,
  ctx,
  inList = false,
}: {
  schema: JsonSchema;
  value: unknown;
  path: FormPath;
  label: string;
  required: boolean;
  ctx: Ctx;
  inList?: boolean;
}) {
  const { schema: s, nullable } = unwrapNullable(schema);
  const title = s.title ?? label;
  const id = fieldId(path);
  const hasError = Boolean(ctx.errors[pathKey(path)]?.length);

  // Optional field that is not filled in: offer to add it.
  if ((!required && value === undefined) || (nullable && value === null)) {
    return (
      <div id={id} className="flex flex-col gap-2">
        <Label text={title} description={s.description} />
        <p className="text-base italic text-stone-500">{nullable ? "Empty" : "Not added"}</p>
        <button type="button" className={addButton} onClick={() => ctx.set(path, defaultFor(s))}>
          + Add: {title}
        </button>
        <Errors path={path} ctx={ctx} />
      </div>
    );
  }

  const clear =
    nullable || !required ? (
      <button type="button" className={`${smallButton} self-start`} onClick={() => ctx.set(path, nullable ? null : undefined)}>
        {nullable ? "Clear" : "Remove"}: {title}
      </button>
    ) : null;

  const type = schemaType(s);
  let control: React.ReactNode;

  if (s.widget === "localized") {
    control = <LocalizedInput value={value} path={path} ctx={ctx} max={s.additionalProperties && typeof s.additionalProperties === "object" ? s.additionalProperties.maxLength : undefined} />;
  } else if (s.widget === "localized-list") {
    control = <LocalizedListInput value={value} path={path} ctx={ctx} />;
  } else if (s.enum) {
    control = (
      <select
        id={`${id}-input`}
        className={`${inputClass} h-14`}
        value={value === undefined ? "" : String(value)}
        onChange={(e) => ctx.set(path, e.target.value === "" ? undefined : e.target.value)}
      >
        <option value="">— choose —</option>
        {s.enum.map((opt) => (
          <option key={String(opt)} value={String(opt)}>
            {humanize(String(opt))}
          </option>
        ))}
      </select>
    );
  } else if (type === "object" && inList) {
    return (
      <div id={id} className="flex flex-col gap-5">
        <Errors path={path} ctx={ctx} />
        <ObjectFields schema={s} value={value} path={path} ctx={ctx} />
      </div>
    );
  } else if (type === "object") {
    return (
      <fieldset id={id} className={`flex flex-col gap-5 rounded-2xl border-2 p-5 ${hasError ? "border-red-400" : "border-stone-300"} bg-stone-50`}>
        <legend className="px-2 text-xl font-bold text-green-900">{title}</legend>
        {s.description && <p className="-mt-2 text-base text-stone-600">{s.description}</p>}
        <Errors path={path} ctx={ctx} />
        <ObjectFields schema={s} value={value} path={path} ctx={ctx} />
        {clear}
      </fieldset>
    );
  } else if (type === "array") {
    return (
      <div id={id} className="flex flex-col gap-3">
        <Label text={title} description={s.description} />
        <Errors path={path} ctx={ctx} />
        <ArrayField schema={s} value={value} path={path} ctx={ctx} itemLabel={s.items?.title ?? "Item"} />
        {clear}
      </div>
    );
  } else if (type === "boolean") {
    control = (
      <input
        id={`${id}-input`}
        type="checkbox"
        className="h-7 w-7 accent-green-800"
        checked={value === true}
        onChange={(e) => ctx.set(path, e.target.checked)}
      />
    );
  } else if (type === "number" || type === "integer") {
    control = (
      <input
        id={`${id}-input`}
        type="number"
        inputMode="decimal"
        step={type === "integer" ? 1 : "any"}
        className={`${inputClass} h-14 max-w-xs`}
        value={typeof value === "number" ? value : ""}
        onChange={(e) => ctx.set(path, e.target.value === "" ? (nullable ? null : undefined) : Number(e.target.value))}
      />
    );
  } else if (type === "string") {
    if (s.widget === "textarea") {
      control = (
        <textarea
          id={`${id}-input`}
          rows={3}
          className={inputClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => ctx.set(path, e.target.value)}
        />
      );
    } else {
      control = (
        <input
          id={`${id}-input`}
          type={s.format === "date" ? "date" : s.format === "uri" ? "url" : "text"}
          className={`${inputClass} h-14`}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => ctx.set(path, e.target.value)}
        />
      );
    }
  } else {
    control = <JsonFallback value={value} path={path} ctx={ctx} />;
  }

  return (
    <div id={id} className="flex flex-col gap-2">
      <Label text={title} description={s.description} htmlFor={`${id}-input`} />
      <div className={hasError ? "rounded-xl ring-2 ring-red-400" : undefined}>{control}</div>
      <Errors path={path} ctx={ctx} />
      {clear}
    </div>
  );
}

function ArrayField({
  schema,
  value,
  path,
  ctx,
  itemLabel,
}: {
  schema: JsonSchema;
  value: unknown;
  path: FormPath;
  ctx: Ctx;
  itemLabel: string;
}) {
  const items = Array.isArray(value) ? value : [];
  const itemSchema = schema.items ?? {};
  const move = (from: number, to: number) => {
    const next = [...items];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    ctx.set(path, next);
  };
  return (
    <div className="flex flex-col gap-3 border-l-4 border-green-200 pl-4">
      {items.length === 0 && <p className="text-base italic text-stone-500">None yet</p>}
      {items.map((item, i) => (
        <div key={i} className="flex flex-col gap-2 rounded-2xl border-2 border-stone-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-auto text-base font-bold text-stone-700">
              {itemLabel} {i + 1}
            </span>
            <button type="button" className={smallButton} disabled={i === 0} onClick={() => move(i, i - 1)} aria-label="Move up">
              ↑
            </button>
            <button
              type="button"
              className={smallButton}
              disabled={i === items.length - 1}
              onClick={() => move(i, i + 1)}
              aria-label="Move down"
            >
              ↓
            </button>
            <button
              type="button"
              className={`${smallButton} border-red-300 text-red-800`}
              onClick={() => ctx.set(path, items.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
          <Field schema={itemSchema} value={item} path={[...path, i]} label={`${itemLabel} ${i + 1}`} required ctx={ctx} inList />
        </div>
      ))}
      <button type="button" className={addButton} onClick={() => ctx.set(path, [...items, defaultFor(itemSchema)])}>
        + Add: {itemLabel}
      </button>
    </div>
  );
}

function LocalizedInput({ value, path, ctx, max }: { value: unknown; path: FormPath; ctx: Ctx; max?: number }) {
  const obj = (value && typeof value === "object" ? value : {}) as Record<string, string>;
  return (
    <div className="flex flex-col gap-3">
      {ctx.languages.map((lang) => {
        const text = obj[lang.code] ?? "";
        return (
          <div key={lang.code} className="flex flex-col gap-1">
            <span className="text-base font-semibold text-stone-700">
              {lang.name} <span className="text-stone-400">({lang.code})</span>
              {!text && <span className="ml-2 text-amber-700">— missing</span>}
            </span>
            <textarea
              lang={lang.code}
              rows={text.length > 80 ? 3 : 2}
              className={inputClass}
              value={text}
              onChange={(e) => ctx.set([...path, lang.code], e.target.value === "" ? undefined : e.target.value)}
            />
            {max !== undefined && (
              <span className={`text-sm ${text.length > max ? "font-bold text-red-700" : "text-stone-500"}`}>
                {text.length} / {max} characters
              </span>
            )}
            <Errors path={[...path, lang.code]} ctx={ctx} />
          </div>
        );
      })}
    </div>
  );
}

function LocalizedListInput({ value, path, ctx }: { value: unknown; path: FormPath; ctx: Ctx }) {
  const obj = (value && typeof value === "object" ? value : {}) as Record<string, string[]>;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-base text-stone-600">One per line.</p>
      {ctx.languages.map((lang) => (
        <LinesInput
          key={lang.code}
          lang={lang}
          initial={(obj[lang.code] ?? []).join("\n")}
          onCommit={(lines) => ctx.set([...path, lang.code], lines.length ? lines : undefined)}
        />
      ))}
    </div>
  );
}

function LinesInput({
  lang,
  initial,
  onCommit,
}: {
  lang: Language;
  initial: string;
  onCommit: (lines: string[]) => void;
}) {
  const [text, setText] = useState(initial);
  return (
    <label className="flex flex-col gap-1">
      <span className="text-base font-semibold text-stone-700">
        {lang.name} <span className="text-stone-400">({lang.code})</span>
      </span>
      <textarea
        lang={lang.code}
        rows={3}
        className={inputClass}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          onCommit(e.target.value.split("\n").map((l) => l.trim()).filter(Boolean));
        }}
      />
    </label>
  );
}

function JsonFallback({ value, path, ctx }: { value: unknown; path: FormPath; ctx: Ctx }) {
  const [text, setText] = useState(JSON.stringify(value ?? null, null, 2));
  const [bad, setBad] = useState(false);
  return (
    <div>
      <textarea
        rows={4}
        className={`${inputClass} font-mono text-base`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          try {
            ctx.set(path, JSON.parse(e.target.value));
            setBad(false);
          } catch {
            setBad(true);
          }
        }}
      />
      {bad && <p className="text-base text-red-700">Not valid JSON yet</p>}
    </div>
  );
}
