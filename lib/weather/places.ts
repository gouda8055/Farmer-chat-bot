import ka from "@/content/regions/ka/districts.json";

/** Districts with a location, from the region pack (content/regions/<code>/districts.json). */
export type Place = { id: string; name_en: string; name_kn: string; lat: number; lon: number };

const PACKS: Record<string, Place[]> = { ka: ka.districts };

export function placesFor(region: string): Place[] {
  return PACKS[region] ?? [];
}

export function findPlace(region: string, id: string): Place | null {
  return placesFor(region).find((p) => p.id === id) ?? null;
}

/** A location from the phone, made coarse (about 10 km) before it leaves the browser or is used. */
export function coarse(n: number): number {
  return Math.round(n * 10) / 10;
}

/** Rough check that a point is in or near India (we only forecast there). */
export function inIndia(lat: number, lon: number): boolean {
  return lat >= 6 && lat <= 37.5 && lon >= 68 && lon <= 98;
}
