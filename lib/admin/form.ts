/**
 * Helpers for the admin form that is generated from the Zod schemas
 * (via z.toJSONSchema). Pure functions, safe in browser and server.
 */
export type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  enum?: unknown[];
  const?: unknown;
  title?: string;
  description?: string;
  widget?: "localized" | "localized-list" | "textarea";
  format?: string;
  minimum?: number;
  maximum?: number;
  maxLength?: number;
  additionalProperties?: JsonSchema | boolean;
};

export type FormPath = (string | number)[];

export const pathKey = (path: FormPath) => path.map(String).join(".");

/** "decision_questions" -> "Decision questions" */
export function humanize(key: string | number): string {
  if (typeof key === "number") return `#${key + 1}`;
  const s = key.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Splits `X | null` into the X part and a nullable flag (keeping title/description). */
export function unwrapNullable(schema: JsonSchema): { schema: JsonSchema; nullable: boolean } {
  if (schema.anyOf) {
    const nonNull = schema.anyOf.filter((s) => s.type !== "null");
    const hasNull = nonNull.length !== schema.anyOf.length;
    if (nonNull.length === 1) {
      return {
        schema: {
          ...nonNull[0],
          title: schema.title ?? nonNull[0].title,
          description: schema.description ?? nonNull[0].description,
        },
        nullable: hasNull,
      };
    }
  }
  return { schema, nullable: false };
}

export function schemaType(schema: JsonSchema): string | undefined {
  return Array.isArray(schema.type) ? schema.type.find((t) => t !== "null") : schema.type;
}

/** A starting value for a new, empty item of this schema. */
export function defaultFor(schema: JsonSchema): unknown {
  const { schema: s, nullable } = unwrapNullable(schema);
  if (nullable) return null;
  if (s.widget === "localized" || s.widget === "localized-list") return {};
  if ("const" in s) return s.const;
  if (s.enum) return undefined;
  switch (schemaType(s)) {
    case "object": {
      const out: Record<string, unknown> = {};
      for (const key of s.required ?? []) {
        const v = defaultFor(s.properties?.[key] ?? {});
        if (v !== undefined) out[key] = v;
      }
      return out;
    }
    case "array":
      return [];
    case "string":
      return "";
    case "boolean":
      return false;
    default:
      return undefined;
  }
}

/** Groups error messages by field path, e.g. { "crop.slug": ["Use lowercase…"] } */
export function errorsByPath(errors: { path: string; message: string }[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const e of errors) (out[e.path] ??= []).push(e.message);
  return out;
}

/** Returns a copy of `root` with the value at `path` replaced (undefined removes it). */
export function setIn(root: unknown, path: FormPath, value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (typeof head === "number") {
    const arr = Array.isArray(root) ? [...root] : [];
    arr[head] = setIn(arr[head], rest, value);
    return arr;
  }
  const obj: Record<string, unknown> =
    root && typeof root === "object" && !Array.isArray(root) ? { ...(root as Record<string, unknown>) } : {};
  const next = setIn(obj[head], rest, value);
  if (next === undefined) delete obj[head];
  else obj[head] = next;
  return obj;
}

/** Human label for a field path using schema titles, e.g. "Crop › ID (slug)". */
export function labelForPath(root: JsonSchema, path: string): string {
  if (!path) return "Whole card";
  const parts: string[] = [];
  let s: JsonSchema | undefined = root;
  for (const seg of path.split(".")) {
    if (!s) {
      parts.push(humanize(seg));
      continue;
    }
    const inner: JsonSchema = unwrapNullable(s).schema;
    if (/^\d+$/.test(seg) && inner.items) {
      parts.push(`#${Number(seg) + 1}`);
      s = inner.items;
    } else if (inner.properties?.[seg]) {
      s = inner.properties[seg];
      parts.push(unwrapNullable(s).schema.title ?? humanize(seg));
    } else if (inner.additionalProperties && typeof inner.additionalProperties === "object") {
      parts.push(seg);
      s = inner.additionalProperties;
    } else {
      parts.push(humanize(seg));
      s = undefined;
    }
  }
  return parts.join(" › ");
}
