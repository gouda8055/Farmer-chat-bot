import { NextResponse } from "next/server";
import { fetchForecast, WEATHER_SOURCE } from "@/lib/weather/forecast";
import { placesFor } from "@/lib/weather/places";
import { resolveWhere, WhereQuery } from "@/lib/weather/where";

/**
 * Weather for one district (?place=mysuru) or a coarse phone location (?lat=12.3&lon=76.6).
 * Without either, returns the list of districts. The location is not saved.
 */
export async function GET(request: Request) {
  const region = process.env.DEFAULT_REGION ?? "ka";
  const params = Object.fromEntries(new URL(request.url).searchParams);
  if (!params.place && !params.lat) {
    return NextResponse.json({ places: placesFor(region).map(({ id, name_en, name_kn }) => ({ id, name_en, name_kn })) });
  }
  const q = WhereQuery.safeParse(params.place ? { place: params.place } : { lat: params.lat, lon: params.lon });
  const where = q.success ? resolveWhere(q.data, region) : null;
  if (!where) return NextResponse.json({ error: "bad_place" }, { status: 400 });
  try {
    const forecast = await fetchForecast(where.lat, where.lon);
    return NextResponse.json(
      { place: { id: where.id, ...where.name }, source: WEATHER_SOURCE, ...forecast },
      { headers: { "cache-control": where.id ? "public, s-maxage=1800, stale-while-revalidate=600" : "private, max-age=600" } },
    );
  } catch (e) {
    console.error("/api/weather:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "weather_unavailable" }, { status: 502 });
  }
}
