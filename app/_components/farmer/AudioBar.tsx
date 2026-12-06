"use client";

import { useEffect, useRef, useState } from "react";
import { speechUrl, stopSpeech, type SpeechRequest } from "./speech";
import { Icon, t, type Lang } from "./ui";

/** The green "hear the answer" bar: play / pause, progress, replay. */
export default function AudioBar({ req, lang, autoPlay = false }: { req: SpeechRequest | null; lang: Lang; autoPlay?: boolean }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "error">("idle");
  const [progress, setProgress] = useState(0);
  const started = useRef(false);

  async function play() {
    if (!req) return;
    try {
      if (!audio.current) {
        setState("loading");
        stopSpeech();
        const a = new Audio(await speechUrl(req));
        a.ontimeupdate = () => setProgress(a.duration ? a.currentTime / a.duration : 0);
        a.onended = () => {
          setState("paused");
          setProgress(1);
        };
        audio.current = a;
      }
      await audio.current.play();
      setState("playing");
    } catch {
      setState("error");
    }
  }

  function pause() {
    audio.current?.pause();
    setState("paused");
  }

  function replay() {
    if (audio.current) audio.current.currentTime = 0;
    void play();
  }

  useEffect(() => {
    if (autoPlay && req && !started.current) {
      started.current = true;
      void play();
    }
    return () => audio.current?.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once per answer
  }, []);

  if (!req) return null;
  const playing = state === "playing";
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-brand p-3 text-white">
      <button
        type="button"
        onClick={playing ? pause : play}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold text-ink"
        aria-label={playing ? "Pause" : t("hearAnswer", lang)}
      >
        <Icon name={playing ? "pause" : "play"} size={22} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-base font-semibold">
          {state === "error" ? t("audioFail", lang) : state === "loading" ? t("loading", lang) : t("hearAnswer", lang)}
        </span>
        <span className="h-1.5 w-full overflow-hidden rounded-full bg-white/30">
          <span className="block h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      </div>
      <button type="button" onClick={replay} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/50" aria-label="Replay">
        <Icon name="replay" size={20} />
      </button>
    </div>
  );
}
