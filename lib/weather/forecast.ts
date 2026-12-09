import { z } from "zod";
import { fitSpoken, forSpeech } from "@/lib/ladder/spoken";

/**
 * Weather from Open-Meteo (free model forecast, no account; owner's decision,
 * 9 Dec 2026). All numbers come straight from the forecast: no AI is involved.
 * The farming tip is one of a few fixed sentences chosen by simple rules.
 */

export const OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
export const WEATHER_SOURCE = { en: "Open-Meteo model forecast", kn: "Open-Meteo ಮಾದರಿ ಮುನ್ಸೂಚನೆ" } as const;

type Lang = "kn" | "en";

const Raw = z.object({
  current: z.object({
    time: z.string(),
    temperature_2m: z.number(),
    weather_code: z.number(),
    relative_humidity_2m: z.number().optional(),
    wind_speed_10m: z.number().optional(),
  }),
  daily: z.object({
    time: z.array(z.string()),
    weather_code: z.array(z.number()),
    temperature_2m_max: z.array(z.number()),
    temperature_2m_min: z.array(z.number()),
    precipitation_probability_max: z.array(z.number().nullable()),
    precipitation_sum: z.array(z.number().nullable()),
    wind_speed_10m_max: z.array(z.number().nullable()),
  }),
});

export type Sky = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "storm";
export type Tip = "rain_today" | "storm" | "hot" | "windy" | "rain_soon" | "dry";

export type Day = { date: string; sky: Sky; max: number; min: number; rainChance: number; rainMm: number; windMax: number };
export type Forecast = {
  updated: string;
  now: { temp: number; sky: Sky; humidity: number | null; wind: number | null };
  days: Day[];
  tip: Tip;
};

export function forecastUrl(lat: number, lon: number): string {
  const p = new URLSearchParams({
    latitude: lat.toFixed(2),
    longitude: lon.toFixed(2),
    current: "temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max",
    timezone: "Asia/Kolkata",
    forecast_days: "4",
  });
  return `${OPEN_METEO_URL}?${p}`;
}

/** WMO weather code -> a simple sky type. */
export function skyFor(code: number): Sky {
  if (code === 0) return "clear";
  if (code <= 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if (code >= 95) return "storm";
  return "rain";
}

/** Picks the one fixed tip that matters most, today first. */
export function tipFor(days: Day[]): Tip {
  const today = days[0];
  if (!today) return "dry";
  if (today.sky === "storm") return "storm";
  if (today.rainChance >= 60 || today.rainMm >= 5) return "rain_today";
  if (today.max >= 38) return "hot";
  if (today.windMax >= 30) return "windy";
  if (days.slice(1).some((d) => d.rainChance >= 60 || d.rainMm >= 5)) return "rain_soon";
  return "dry";
}

/** Reads Open-Meteo's answer; throws if it is not what we expect. */
export function parseForecast(json: unknown): Forecast {
  const r = Raw.parse(json);
  const d = r.daily;
  const days: Day[] = d.time.map((date, i) => ({
    date,
    sky: skyFor(d.weather_code[i]),
    max: Math.round(d.temperature_2m_max[i]),
    min: Math.round(d.temperature_2m_min[i]),
    rainChance: Math.round(d.precipitation_probability_max[i] ?? 0),
    rainMm: Math.round((d.precipitation_sum[i] ?? 0) * 10) / 10,
    windMax: Math.round(d.wind_speed_10m_max[i] ?? 0),
  }));
  return {
    updated: r.current.time,
    now: {
      temp: Math.round(r.current.temperature_2m),
      sky: skyFor(r.current.weather_code),
      humidity: r.current.relative_humidity_2m ?? null,
      wind: r.current.wind_speed_10m != null ? Math.round(r.current.wind_speed_10m) : null,
    },
    days,
    tip: tipFor(days),
  };
}

export async function fetchForecast(lat: number, lon: number, fetchImpl: typeof fetch = fetch): Promise<Forecast> {
  const res = await fetchImpl(forecastUrl(lat, lon), { next: { revalidate: 1800 }, signal: AbortSignal.timeout(8000) } as RequestInit);
  if (!res.ok) throw new Error(`Open-Meteo answered ${res.status}`);
  return parseForecast(await res.json());
}

export const SKY_TEXT: Record<Sky, Record<Lang, string>> = {
  clear: { en: "Clear sky", kn: "ಶುಭ್ರ ಆಕಾಶ" },
  partly: { en: "Partly cloudy", kn: "ಭಾಗಶಃ ಮೋಡ" },
  cloudy: { en: "Cloudy", kn: "ಮೋಡ ಕವಿದಿದೆ" },
  fog: { en: "Fog", kn: "ಮಂಜು" },
  drizzle: { en: "Light rain", kn: "ತುಂತುರು ಮಳೆ" },
  rain: { en: "Rain", kn: "ಮಳೆ" },
  storm: { en: "Thunderstorm", kn: "ಗುಡುಗು ಸಹಿತ ಮಳೆ" },
};

export const TIP_TEXT: Record<Tip, Record<Lang, string>> = {
  rain_today: {
    en: "Rain is likely today. Do not spray or spread fertiliser today, and keep field drains open.",
    kn: "ಇಂದು ಮಳೆ ಸಾಧ್ಯತೆ ಇದೆ. ಇಂದು ಸಿಂಪಡಣೆ ಅಥವಾ ಗೊಬ್ಬರ ಹಾಕಬೇಡಿ. ಹೊಲದಲ್ಲಿ ನೀರು ಹರಿದು ಹೋಗಲು ಕಾಲುವೆ ತೆರೆದಿಡಿ.",
  },
  storm: {
    en: "Thunderstorm expected. Stay away from open fields and tall trees during lightning, and keep animals in shelter.",
    kn: "ಗುಡುಗು ಸಹಿತ ಮಳೆ ಸಾಧ್ಯತೆ. ಮಿಂಚು ಇರುವಾಗ ಬಯಲು ಹೊಲ ಮತ್ತು ಎತ್ತರದ ಮರಗಳಿಂದ ದೂರವಿರಿ. ಜಾನುವಾರುಗಳನ್ನು ಕೊಟ್ಟಿಗೆಯಲ್ಲಿ ಇಡಿ.",
  },
  hot: {
    en: "Very hot today. Water crops in the early morning or evening, and give animals shade and water.",
    kn: "ಇಂದು ತುಂಬಾ ಬಿಸಿಲು. ಬೆಳೆಗಳಿಗೆ ಬೆಳಿಗ್ಗೆ ಬೇಗ ಅಥವಾ ಸಂಜೆ ನೀರು ಕೊಡಿ. ಜಾನುವಾರುಗಳಿಗೆ ನೆರಳು ಮತ್ತು ನೀರು ಕೊಡಿ.",
  },
  windy: {
    en: "Strong wind today. Avoid spraying, and support tall or young plants.",
    kn: "ಇಂದು ಜೋರು ಗಾಳಿ. ಸಿಂಪಡಣೆ ಮಾಡಬೇಡಿ. ಎತ್ತರದ ಅಥವಾ ಎಳೆಯ ಗಿಡಗಳಿಗೆ ಆಧಾರ ಕೊಡಿ.",
  },
  rain_soon: {
    en: "Rain is likely in the next days. Plan harvesting and drying of produce before it.",
    kn: "ಮುಂದಿನ ದಿನಗಳಲ್ಲಿ ಮಳೆ ಸಾಧ್ಯತೆ ಇದೆ. ಅದಕ್ಕಿಂತ ಮೊದಲು ಕೊಯ್ಲು ಮತ್ತು ಒಣಗಿಸುವ ಕೆಲಸ ಮುಗಿಸಿ.",
  },
  dry: {
    en: "Dry weather. A good time for field work. Check soil moisture before watering.",
    kn: "ಒಣ ಹವೆ. ಹೊಲದ ಕೆಲಸಕ್ಕೆ ಒಳ್ಳೆಯ ಸಮಯ. ನೀರು ಕೊಡುವ ಮೊದಲು ಮಣ್ಣಿನ ತೇವ ನೋಡಿ.",
  },
};

/** The read-aloud weather report: short sentences, numbers in words, at most 400 characters. */
export function weatherSpoken(f: Forecast, place: string, language: Lang): string {
  const t = f.days[0];
  const lines =
    language === "kn"
      ? [
          `${place} ಹವಾಮಾನ. ಈಗ ${f.now.temp} ಡಿಗ್ರಿ, ${SKY_TEXT[f.now.sky].kn}.`,
          t ? `ಇಂದು ಗರಿಷ್ಠ ${t.max}, ಕನಿಷ್ಠ ${t.min} ಡಿಗ್ರಿ. ಮಳೆ ಸಾಧ್ಯತೆ ಶೇಕಡ ${t.rainChance}.` : "",
          TIP_TEXT[f.tip].kn,
        ]
      : [
          `Weather for ${place}. Now ${f.now.temp} degrees, ${SKY_TEXT[f.now.sky].en.toLowerCase()}.`,
          t ? `Today high ${t.max}, low ${t.min} degrees. Chance of rain ${t.rainChance} percent.` : "",
          TIP_TEXT[f.tip].en,
        ];
  const ending = language === "kn" ? "ಇದು ಮಾದರಿ ಮುನ್ಸೂಚನೆ." : "This is a model forecast.";
  return fitSpoken(lines.filter(Boolean).map((l) => forSpeech(l, language)), "", ending);
}
