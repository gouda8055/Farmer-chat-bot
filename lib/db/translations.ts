/**
 * Finds every { "en": "...", "kn": "..." } text object in a value and reports
 * the region languages that are missing from it.
 */
export function findMissingTranslations(
  value: unknown,
  languages: string[],
  at = "",
): { path: string; missing: string[] }[] {
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => findMissingTranslations(v, languages, at ? `${at}.${i}` : String(i)));
  }
  if (!value || typeof value !== "object") return [];
  const entries = Object.entries(value);
  const isLocalizedText =
    entries.length > 0 && entries.every(([k, v]) => /^[a-z]{2,3}$/.test(k) && typeof v === "string");
  if (isLocalizedText) {
    const missing = languages.filter((l) => !(l in value));
    return missing.length ? [{ path: at, missing }] : [];
  }
  return entries.flatMap(([k, v]) => findMissingTranslations(v, languages, at ? `${at}.${k}` : k));
}
