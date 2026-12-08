"use client";

import { useEffect, useRef, useState } from "react";
import { sharedPlayer, speechUrl, stopSpeech, unlockAudio, type SpeechRequest } from "./speech";
import { Icon, t, type Lang } from "./ui";

type State = "loading" | "ready" | "playing" | "paused" | "error";

/**
 * The green "hear the answer" bar: play / pause, progress, replay.
 * The audio is fetched as soon as the answer opens, so a tap plays it at once
 * (iPhones only allow sound that starts directly from a tap).
 */
export default function AudioBar({
  req,
  lang,
  autoPlay = false,
  onEnded,
}: {
  req: SpeechRequest | null;
  lang: Lang;
  autoPlay?: boolean;
  /** Called when the answer has been read to the end (hands-free listens again). */
  onEnded?: () => void;
}) {
  const [state, setState] = useState<State>("loading");
  const [progress, setProgress] = useState(0);
  const url = useRef<string | null>(null);
  const endedRef = useRef(onEnded);
  useEffect(() => {
    endedRef.current = onEnded;
  }, [onEnded]);
  const reqKey = req ? JSON.stringify(req) : "";

  const mine = () => url.current !== null && sharedPlayer().src === url.current;

  async function start(fromTap: boolean) {
    const p = sharedPlayer();
    if (!url.current) {
      if (fromTap) unlockAudio();
      return;
    }
    if (!mine()) {
      p.pause();
      p.src = url.current;
    }
    try {
      await p.play();
      setState("playing");
    } catch {
      // The phone refused to start sound without a tap: wait for one.
      setState("ready");
    }
  }

  useEffect(() => {
    if (!req) return;
    let live = true;
    const p = sharedPlayer();
    const onTime = () => mine() && setProgress(p.duration ? p.currentTime / p.duration : 0);
    const onEnd = () => {
      if (!mine()) return;
      setState("paused");
      setProgress(1);
      endedRef.current?.();
    };
    const onPause = () => mine() && setState((s) => (s === "playing" ? "paused" : s));
    p.addEventListener("timeupdate", onTime);
    p.addEventListener("ended", onEnd);
    p.addEventListener("pause", onPause);

    speechUrl(req)
      .then((u) => {
        if (!live) return;
        url.current = u;
        setState("ready");
        if (autoPlay) void start(false);
      })
      .catch(() => live && setState("error"));

    return () => {
      live = false;
      if (mine()) stopSpeech();
      p.removeEventListener("timeupdate", onTime);
      p.removeEventListener("ended", onEnd);
      p.removeEventListener("pause", onPause);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per answer
  }, [reqKey]);

  if (!req) return null;
  const playing = state === "playing";

  function toggle() {
    if (playing) {
      sharedPlayer().pause();
      setState("paused");
    } else void start(true);
  }

  function replay() {
    if (mine()) sharedPlayer().currentTime = 0;
    void start(true);
  }

  const label =
    state === "error" ? t("audioFail", lang) : state === "loading" ? t("loading", lang) : t("hearAnswer", lang);

  return (
    <div className="flex w-fit max-w-full items-center gap-1 rounded-full bg-mint p-1 pr-2">
      <button
        type="button"
        onClick={toggle}
        disabled={state === "loading" || state === "error"}
        className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-base font-bold text-brand-dark shadow-sm disabled:opacity-60"
        aria-label={playing ? "Pause" : t("hearAnswer", lang)}
      >
        <Icon name={playing ? "pause" : "speaker"} size={20} color="#1E7A3C" />
        <span>{state === "error" || state === "loading" ? label : t("listen", lang)}</span>
      </button>
      <span className="mx-1 h-1.5 w-16 overflow-hidden rounded-full bg-white sm:w-24" aria-hidden="true">
        <span className="block h-full rounded-full bg-brand transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
      </span>
      <button
        type="button"
        onClick={replay}
        disabled={state === "loading" || state === "error"}
        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-brand disabled:opacity-60"
        aria-label="Replay"
      >
        <Icon name="replay" size={18} />
      </button>
    </div>
  );
}
