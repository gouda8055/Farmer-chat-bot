"use client";

import { useEffect, useState } from "react";
import { SKY_TEXT, TIP_TEXT, type Forecast, type Sky } from "@/lib/weather/forecast";
import AudioBar from "./AudioBar";
import { Icon, t, telHref, type Lang } from "./ui";

/**
 * Weather screen: pick a district (or use the phone's location, made coarse
 * and not saved), then see today's temperature, rain chance, the next days and
 * one simple farming tip. Numbers come from the Open-Meteo forecast only.
 */

type PlaceName = { id: string; name_en: string; name_kn: string };
type Reply = Forecast & { place: { id: string | null; en: string; kn: string }; source: { en: string; kn: string } };
type Where = { place: string } | { lat: number; lon: number };
const PLACE_KEY = "fab_place";

export default function Weather({ lang, helpline }: { lang: Lang; helpline: { name: string; number: string } }) {
  const [places, setPlaces] = useState<PlaceName[]>([]);
  const [where, setWhere] = useState<Where | null>(null);
  const [data, setData] = useState<Reply | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed" | "noLocation">("idle");
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    let live = true;
    fetch("/api/weather")
      .then((r) => (r.ok ? (r.json() as Promise<{ places: PlaceName[] }>) : { places: [] }))
      .then((d) => live && setPlaces(d.places))
      .catch(() => undefined);
    const saved = localStorage.getItem(PLACE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved district once
    if (saved) setWhere({ place: saved });
    else setPicking(true);
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!where) return;
    let live = true;
    const qs = "place" in where ? `place=${encodeURIComponent(where.place)}` : `lat=${where.lat}&lon=${where.lon}`;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- show "loading" while the forecast comes
    setState("loading");
    fetch(`/api/weather?${qs}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as Reply;
        if (live) {
          setData(d);
          setState("idle");
        }
      })
      .catch(() => live && setState("failed"));
    return () => {
      live = false;
    };
  }, [where]);

  function pick(id: string) {
    localStorage.setItem(PLACE_KEY, id);
    setPicking(false);
    setWhere({ place: id });
  }

  function useLocation() {
    if (!navigator.geolocation) return setState("noLocation");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPicking(false);
        // About 10 km accuracy is enough for a forecast; the exact spot never leaves the phone.
        setWhere({ lat: Math.round(pos.coords.latitude * 10) / 10, lon: Math.round(pos.coords.longitude * 10) / 10 });
      },
      () => setState("noLocation"),
      { maximumAge: 3_600_000, timeout: 10_000 },
    );
  }

  const placeName = data ? data.place[lang] : "";

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {data && !picking && (
          <span className="flex min-h-11 items-center gap-1.5 rounded-full bg-white px-4 text-base font-bold text-brand-dark shadow-sm">
            <PinIcon /> {placeName}
          </span>
        )}
        <button type="button" onClick={() => setPicking((p) => !p)} className="min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-brand shadow-sm">
          {t("changePlace", lang)}
        </button>
      </div>

      {picking && (
        <section className="flex flex-col gap-3 rounded-3xl bg-white p-4 shadow-sm">
          <h2 className="text-lg font-bold">{t("pickDistrict", lang)}</h2>
          <button type="button" onClick={useLocation} className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand text-base font-bold text-white">
            <PinIcon /> {t("useLocation", lang)}
          </button>
          <p className="text-sm text-muted">{t("locationNote", lang)}</p>
          <div className="grid max-h-80 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
            {places.map((p) => (
              <button key={p.id} type="button" onClick={() => pick(p.id)} className="min-h-12 rounded-2xl bg-mint px-3 py-2 text-left text-base font-semibold text-brand-dark">
                {lang === "kn" ? p.name_kn : p.name_en}
              </button>
            ))}
          </div>
        </section>
      )}

      {state === "loading" && <p className="animate-pulse rounded-3xl bg-white p-6 text-center text-muted">{t("loading", lang)}</p>}
      {(state === "failed" || state === "noLocation") && (
        <p className="rounded-2xl bg-warn-bg p-4 text-base text-warn-ink" role="alert">
          {t(state === "failed" ? "weatherFailed" : "noLocation", lang)}{" "}
          {state === "failed" && (
            <a className="font-bold underline" href={telHref(helpline.number)}>
              {helpline.number}
            </a>
          )}
        </p>
      )}

      {data && state !== "loading" && !picking && <ForecastCard lang={lang} data={data} where={where} />}
    </>
  );
}

function ForecastCard({ lang, data, where }: { lang: Lang; data: Reply; where: Where | null }) {
  const today = data.days[0];
  return (
    <>
      <section className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm">
        <div className="flex items-center gap-4">
          <SkyIcon sky={data.now.sky} size={84} />
          <div className="flex flex-col">
            <span className="text-5xl font-extrabold leading-none text-ink">{data.now.temp}°C</span>
            <span className="mt-1 text-lg font-semibold text-muted">{SKY_TEXT[data.now.sky][lang]}</span>
          </div>
        </div>
        {today && (
          <div className="grid grid-cols-3 gap-2 text-center">
            <Stat label={t("highLow", lang)} value={`${today.max}° / ${today.min}°`} />
            <Stat label={t("rainChance", lang)} value={`💧 ${today.rainChance}%`} />
            <Stat label={t("wind", lang)} value={`${data.now.wind ?? today.windMax} km/h`} />
          </div>
        )}
        <div className="grid grid-cols-4 gap-1 border-t border-line pt-3 text-center">
          {data.days.map((d, i) => (
            <div key={d.date} className="flex flex-col items-center gap-1">
              <span className="text-sm font-bold">{dayName(d.date, i, lang)}</span>
              <SkyIcon sky={d.sky} size={30} />
              <span className="text-sm font-semibold">
                {d.max}°/{d.min}°
              </span>
              <span className="text-xs text-muted">💧 {d.rainChance}%</span>
            </div>
          ))}
        </div>
      </section>

      <section className="flex gap-3 rounded-3xl bg-[#fff6dc] p-4 shadow-sm">
        <Icon name="leaf" size={26} color="#3f8a2a" className="mt-0.5 shrink-0" />
        <div className="flex flex-col gap-1">
          <span className="text-base font-bold text-[#5c3a00]">{t("farmTip", lang)}:</span>
          <p className="text-lg leading-relaxed text-ink">{TIP_TEXT[data.tip][lang]}</p>
        </div>
      </section>

      {where && (
        <AudioBar key={`${JSON.stringify(where)}-${lang}-${data.updated}`} req={{ weather: where, language: lang, updated: data.updated }} lang={lang} />
      )}

      <p className="flex items-start gap-1.5 text-sm text-muted">
        <Icon name="check" size={16} color="#1E7A3C" className="mt-0.5 shrink-0" />
        <span>
          {t("source", lang)}: {data.source[lang]} · {t("updatedAt", lang)} {data.updated.slice(11, 16)}. {t("modelNote", lang)}
        </span>
      </p>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-2xl bg-mint px-2 py-2.5">
      <span className="text-xs font-semibold text-muted">{label}</span>
      <span className="text-base font-bold text-brand-dark">{value}</span>
    </div>
  );
}

function dayName(date: string, i: number, lang: Lang): string {
  if (i === 0) return t("today", lang);
  if (i === 1) return t("tomorrow", lang);
  const d = new Date(`${date}T12:00:00+05:30`);
  return d.toLocaleDateString(lang === "kn" ? "kn-IN" : "en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
}

function PinIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
      <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" />
      <circle cx="12" cy="9.5" r="2.5" />
    </svg>
  );
}

/** Simple drawn weather pictures (no downloads). */
function SkyIcon({ sky, size }: { sky: Sky; size: number }) {
  const sun = <circle cx="22" cy="20" r="9" fill="#f5b82e" />;
  const cloud = (fill: string) => <path d="M16 44h26a9 9 0 0 0 0-18 12 12 0 0 0-22.6 3A7.5 7.5 0 0 0 16 44z" fill={fill} />;
  const drops = (
    <g stroke="#3b82c4" strokeWidth="3" strokeLinecap="round">
      <path d="M22 49l-2 5M31 49l-2 5M40 49l-2 5" />
    </g>
  );
  return (
    <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden="true" className="shrink-0">
      {sky === "clear" && (
        <>
          <circle cx="30" cy="30" r="13" fill="#f5b82e" />
          <g stroke="#f5b82e" strokeWidth="3" strokeLinecap="round">
            <path d="M30 6v6M30 48v6M6 30h6M48 30h6M13 13l4 4M43 43l4 4M47 13l-4 4M17 43l-4 4" />
          </g>
        </>
      )}
      {sky === "partly" && (
        <>
          {sun}
          {cloud("#dfe7ef")}
        </>
      )}
      {sky === "cloudy" && cloud("#b9c6d3")}
      {sky === "fog" && (
        <>
          {cloud("#cfd8e1")}
          <path d="M12 50h36M18 55h26" stroke="#9aa8b6" strokeWidth="3" strokeLinecap="round" />
        </>
      )}
      {(sky === "drizzle" || sky === "rain") && (
        <>
          {cloud("#7fa7cf")}
          {drops}
        </>
      )}
      {sky === "storm" && (
        <>
          {cloud("#6b7f95")}
          <path d="M31 44l-6 9h6l-3 7 9-11h-6l3-5z" fill="#f5b82e" />
        </>
      )}
    </svg>
  );
}
