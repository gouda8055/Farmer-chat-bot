import { z } from "zod";
import { coarse, findPlace, inIndia } from "./places";

/** Where to forecast: a district from the region pack, or a coarse point from the phone. */
export const WhereQuery = z.union([
  z.object({ place: z.string().regex(/^[a-z-]{2,40}$/) }),
  z.object({ lat: z.coerce.number().min(-90).max(90), lon: z.coerce.number().min(-180).max(180) }),
]);
export type WhereQuery = z.infer<typeof WhereQuery>;

export type Where = { id: string | null; name: { en: string; kn: string }; lat: number; lon: number };

export function resolveWhere(q: WhereQuery, region: string): Where | null {
  if ("place" in q) {
    const p = findPlace(region, q.place);
    return p ? { id: p.id, name: { en: p.name_en, kn: p.name_kn }, lat: p.lat, lon: p.lon } : null;
  }
  const lat = coarse(q.lat);
  const lon = coarse(q.lon);
  if (!inIndia(lat, lon)) return null;
  return { id: null, name: { en: "your area", kn: "ನಿಮ್ಮ ಪ್ರದೇಶ" }, lat, lon };
}
