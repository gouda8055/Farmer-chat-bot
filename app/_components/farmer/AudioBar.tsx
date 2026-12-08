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
    <div className="flex items-center gap-3 rounded-2xl bg-brand p-3 text-white">
      <button
        type="button"
        onClick={toggle}
        disabled={state === "loading" || state === "error"}
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold text-ink disabled:opacity-60"
        aria-label={playing ? "Pause" : t("hearAnswer", lang)}
      >
        <Icon name={playing ? "pause" : "play"} size={22} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <span className="text-base font-semibold">{label}</span>
        <span className="h-1.5 w-full overflow-hidden rounded-full bg-white/30">
          <span className="block h-full rounded-full bg-gold transition-[width]" style={{ width: `${Math.round(progress * 100)}%` }} />
        </span>
      </div>
      <button
        type="button"
        onClick={replay}
        disabled={state === "loading" || state === "error"}
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/50 disabled:opacity-60"
        aria-label="Replay"
      >
        <Icon name="replay" size={20} />
      </button>
    </div>
  );
}
