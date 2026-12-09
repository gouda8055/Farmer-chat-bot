import { describe, expect, it } from "vitest";
import { fetchForecast, forecastUrl, parseForecast, skyFor, tipFor, weatherSpoken, type Day } from "@/lib/weather/forecast";
import { coarse, findPlace, inIndia, placesFor } from "@/lib/weather/places";
import { resolveWhere, WhereQuery } from "@/lib/weather/where";
import { SPOKEN_LIMIT } from "@/lib/ladder/spoken";

const sample = {
  current: { time: "2026-12-09T10:15", temperature_2m: 33.6, weather_code: 2, relative_humidity_2m: 55, wind_speed_10m: 9.4 },
  daily: {
    time: ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"],
    weather_code: [61, 3, 0, 95],
    temperature_2m_max: [34.2, 33.1, 32.4, 31.0],
    temperature_2m_min: [21.8, 21.0, 20.2, 19.4],
    precipitation_probability_max: [70, 60, 40, null],
    precipitation_sum: [6.2, 1.0, 0, null],
    wind_speed_10m_max: [14, 12, 10, null],
  },
};

const day = (over: Partial<Day> = {}): Day => ({ date: "2026-12-09", sky: "clear", max: 30, min: 20, rainChance: 0, rainMm: 0, windMax: 5, ...over });

describe("weather forecast", () => {
  it("asks Open-Meteo for 4 days in India time", () => {
    const u = new URL(forecastUrl(12.3, 76.64));
    expect(u.host).toBe("api.open-meteo.com");
    expect(u.searchParams.get("timezone")).toBe("Asia/Kolkata");
    expect(u.searchParams.get("forecast_days")).toBe("4");
    expect(u.searchParams.get("latitude")).toBe("12.30");
  });

  it("reads the forecast, rounding numbers and filling gaps", () => {
    const f = parseForecast(sample);
    expect(f.now).toEqual({ temp: 34, sky: "partly", humidity: 55, wind: 9 });
    expect(f.days).toHaveLength(4);
    expect(f.days[0]).toMatchObject({ sky: "rain", max: 34, min: 22, rainChance: 70, rainMm: 6.2 });
    expect(f.days[3]).toMatchObject({ sky: "storm", rainChance: 0, rainMm: 0, windMax: 0 });
    expect(f.tip).toBe("rain_today");
  });

  it("refuses an answer in the wrong shape", () => {
    expect(() => parseForecast({ current: {} })).toThrow();
  });

  it("names the sky from the weather code", () => {
    expect([0, 1, 3, 45, 53, 63, 81, 96].map(skyFor)).toEqual(["clear", "partly", "cloudy", "fog", "drizzle", "rain", "rain", "storm"]);
  });

  it("picks the most important tip", () => {
    expect(tipFor([day({ sky: "storm", rainChance: 90 })])).toBe("storm");
    expect(tipFor([day({ rainChance: 65 })])).toBe("rain_today");
    expect(tipFor([day({ max: 39 })])).toBe("hot");
    expect(tipFor([day({ windMax: 35 })])).toBe("windy");
    expect(tipFor([day(), day({ rainMm: 8 })])).toBe("rain_soon");
    expect(tipFor([day(), day()])).toBe("dry");
    expect(tipFor([])).toBe("dry");
  });

  it("reads the report aloud in short sentences, numbers in words, within the limit", () => {
    const f = parseForecast(sample);
    const en = weatherSpoken(f, "Mysuru", "en");
    expect(en).toMatch(/^Weather for Mysuru\. Now thirty-four degrees/);
    expect(en).toContain("Chance of rain seventy percent");
    expect(en).not.toMatch(/\d/);
    expect(en).toMatch(/model forecast\.$/);
    const kn = weatherSpoken(f, "ಮೈಸೂರು", "kn");
    expect(kn.startsWith("ಮೈಸೂರು ಹವಾಮಾನ")).toBe(true);
    for (const s of [en, kn]) expect(s.length).toBeLessThanOrEqual(SPOKEN_LIMIT);
  });

  it("never names a chemical or an amount in a tip", () => {
    const f = parseForecast(sample);
    for (const tip of ["rain_today", "storm", "hot", "windy", "rain_soon", "dry"] as const) {
      const s = weatherSpoken({ ...f, tip }, "Mysuru", "en");
      expect(s).not.toMatch(/₹|ml|litre|kg|gram/i);
    }
  });

  it("reports a failed request", async () => {
    const bad = (async () => new Response("nope", { status: 500 })) as unknown as typeof fetch;
    await expect(fetchForecast(12.3, 76.6, bad)).rejects.toThrow(/500/);
    const ok = (async () => Response.json(sample)) as unknown as typeof fetch;
    expect((await fetchForecast(12.3, 76.6, ok)).now.temp).toBe(34);
  });
});

describe("weather places", () => {
  it("lists all 31 Karnataka districts with Kannada names inside Karnataka", () => {
    const ka = placesFor("ka");
    expect(ka).toHaveLength(31);
    expect(new Set(ka.map((p) => p.id)).size).toBe(31);
    for (const p of ka) {
      expect(p.name_kn).toMatch(/[ಀ-೿]/);
      expect(p.lat).toBeGreaterThan(11.5);
      expect(p.lat).toBeLessThan(18.5);
      expect(p.lon).toBeGreaterThan(74);
      expect(p.lon).toBeLessThan(78.6);
    }
    expect(placesFor("xx")).toEqual([]);
  });

  it("finds a district or a coarse phone location, and nothing else", () => {
    expect(findPlace("ka", "mysuru")?.name_kn).toBe("ಮೈಸೂರು");
    expect(resolveWhere({ place: "mysuru" }, "ka")).toMatchObject({ id: "mysuru", lat: 12.3 });
    expect(resolveWhere({ place: "atlantis" }, "ka")).toBeNull();
    expect(resolveWhere({ lat: 12.34567, lon: 76.65432 }, "ka")).toMatchObject({ id: null, lat: 12.3, lon: 76.7 });
    expect(resolveWhere({ lat: 51.5, lon: -0.1 }, "ka")).toBeNull();
    expect(coarse(12.349)).toBe(12.3);
    expect(inIndia(28.6, 77.2)).toBe(true);
    expect(WhereQuery.safeParse({ place: "../etc" }).success).toBe(false);
  });
});
