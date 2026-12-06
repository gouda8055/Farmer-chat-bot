/**
 * Lists what changed between two versions of a card, e.g.
 *   { path: "symptoms.0.kn", op: "changed", from: "old", to: "new" }
 * Stored with every saved version so reviewers can see exactly what was edited.
 */
export type DiffEntry = {
  path: string;
  op: "added" | "removed" | "changed";
  from?: unknown;
  to?: unknown;
};

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function jsonDiff(before: unknown, after: unknown, path = ""): DiffEntry[] {
  if (before === after) return [];
  if (before === undefined) return [{ path, op: "added", to: after }];
  if (after === undefined) return [{ path, op: "removed", from: before }];

  const join = (key: string | number) => (path ? `${path}.${key}` : String(key));

  if (Array.isArray(before) && Array.isArray(after)) {
    const out: DiffEntry[] = [];
    const len = Math.max(before.length, after.length);
    for (let i = 0; i < len; i++) out.push(...jsonDiff(before[i], after[i], join(i)));
    return out;
  }
  if (isObject(before) && isObject(after)) {
    const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
    return keys.flatMap((k) => jsonDiff(before[k], after[k], join(k)));
  }
  return [{ path, op: "changed", from: before, to: after }];
}
