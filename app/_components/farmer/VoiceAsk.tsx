"use client";

import { useEffect, useRef, useState } from "react";
import { createEndpointer } from "@/lib/audio/endpoint";
import { startRecording, type Recording } from "@/lib/audio/recorder";
import { MAX_SECONDS } from "@/lib/audio/wav";
import { playSpeech, unlockAudio } from "./speech";
import { Bi, Icon, t, TEXT, type Lang } from "./ui";

type State =
  | { s: "idle" }
  | { s: "listening"; seconds: number }
  | { s: "understanding" }
  | { s: "heard"; text: string; editing: boolean; auto: boolean }
  | { s: "not_heard" }
  | { s: "blocked" }
  | { s: "down" };

const EXAMPLES: Record<Lang, string[]> = {
  kn: ["ಕಡಲೆ ಗಿಡ ಒಣಗುತ್ತಿದೆ", "ಕಿಸಾನ್ ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಬಡ್ಡಿ ಎಷ್ಟು?", "ಮಣ್ಣು ಪರೀಕ್ಷೆ ಹೇಗೆ ಮಾಡಿಸುವುದು?"],
  en: ["My chickpea plants are drying", "What is the interest on Kisan Credit Card?", "How do I get a soil test?"],
};

/**
 * The "ask by voice" screen: tap the mic, speak (up to 30 s), see "You said: …",
 * fix it if needed, then get the answer. Typing works the same way.
 */
export default function VoiceAsk(props: {
  lang: Lang;
  busy: boolean;
  autoStart?: boolean;
  /** Started by itself (hands-free), not by a tap: if the phone refuses the mic, just wait for a tap. */
  quietFail?: boolean;
  handsFree: boolean;
  onHandsFree: (on: boolean) => void;
  onAsk: (text: string, voice: boolean) => void;
  fallback: React.ReactNode;
}) {
  const { lang, busy, onAsk, handsFree } = props;
  const [countdown, setCountdown] = useState(0);
  const askRef = useRef(onAsk);
  useEffect(() => {
    askRef.current = onAsk;
  }, [onAsk]);
  const [state, setState] = useState<State>({ s: "idle" });
  const [typed, setTyped] = useState("");
  const [level, setLevel] = useState(0);
  const rec = useRef<Recording | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  function clearTimer() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }

  async function start(auto = false) {
    if (busy) return;
    // Stops by itself when the farmer stops talking (or never starts).
    const ep = createEndpointer();
    let ended = false;
    const end = (noSpeech: boolean) => {
      if (ended) return;
      ended = true;
      void stop(noSpeech);
    };
    try {
      rec.current = await startRecording({
        onLevel: (l) => {
          setLevel(l);
          const st = ep.push(l, performance.now());
          if (st === "done") end(false);
          if (st === "no_speech") end(true);
        },
        onAutoStop: () => end(false),
      });
    } catch {
      setState(auto ? { s: "idle" } : { s: "blocked" });
      return;
    }
    const began = Date.now();
    setState({ s: "listening", seconds: 0 });
    timer.current = setInterval(() => setState({ s: "listening", seconds: Math.min(MAX_SECONDS, Math.floor((Date.now() - began) / 1000)) }), 250);
  }

  async function stop(noSpeech = false) {
    unlockAudio();
    const r = rec.current;
    rec.current = null;
    clearTimer();
    if (!r) return;
    if (noSpeech) {
      r.cancel();
      setState({ s: "not_heard" });
      void playSpeech({ ui_key: "ask_again", language: lang }).catch(() => undefined);
      return;
    }
    const wav = await r.stop();
    setState({ s: "understanding" });
    try {
      const form = new FormData();
      form.append("audio", new Blob([wav as Uint8Array<ArrayBuffer>], { type: "audio/wav" }), "q.wav");
      form.append("language", lang);
      const res = await fetch("/api/voice/stt", { method: "POST", body: form });
      if (res.status === 503) return setState({ s: "down" });
      const data = (await res.json()) as { transcript?: string; empty?: boolean };
      if (!res.ok || data.empty || !data.transcript) {
        setState({ s: "not_heard" });
        void playSpeech({ ui_key: "ask_again", language: lang }).catch(() => undefined);
        return;
      }
      setState({ s: "heard", text: data.transcript, editing: false, auto: handsFree });
      if (handsFree) setCountdown(3);
    } catch {
      setState({ s: "not_heard" });
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the home screen's mic button opens this screen already listening
    if (props.autoStart) void start(props.quietFail);
    return () => {
      clearTimer();
      rec.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);

  // Hands-free: "You said: …" stays on screen for 3 seconds (Edit or Cancel stops it), then it is sent.
  const autoSend = state.s === "heard" && state.auto && !state.editing && !busy;
  useEffect(() => {
    if (!autoSend) return;
    const id = setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1);
      else if (state.s === "heard") askRef.current(state.text.trim(), true);
    }, 1000);
    return () => clearTimeout(id);
  }, [autoSend, countdown, state]);

  const listening = state.s === "listening";

  return (
    <div className="flex flex-1 flex-col gap-5">
      {state.s === "heard" ? (
        <section className="flex flex-col gap-3">
          <Bi k="heardRight" lang={lang} big="text-xl" />
          <div className="rounded-2xl border border-line bg-soft p-4">
            <span className="text-sm font-semibold text-muted">{t("youSaid", lang)}:</span>
            {state.editing ? (
              <textarea
                value={state.text}
                onChange={(e) => setState({ ...state, text: e.target.value })}
                maxLength={500}
                rows={3}
                autoFocus
                className="mt-1 w-full rounded-xl border border-line bg-white p-2 text-lg"
                aria-label={t("youSaid", lang)}
              />
            ) : (
              <p className="mt-1 text-xl font-semibold">“{state.text}”</p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setState({ ...state, editing: !state.editing, auto: false })}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-white text-base font-semibold"
            >
              <Icon name="edit" size={18} color="#1B6B3A" /> {t("edit", lang)}
            </button>
            <button
              type="button"
              onClick={() => void start()}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line bg-white text-base font-semibold"
            >
              <Icon name="mic" size={18} color="#1B6B3A" /> {t("sayAgain", lang)}
            </button>
          </div>
          {autoSend && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-tint p-3 text-base font-semibold text-brand-dark" role="status">
              <span>
                {t("sendingIn", lang)} {countdown}…
              </span>
              <button type="button" onClick={() => setState({ ...state, auto: false })} className="rounded-lg border border-line bg-white px-3 py-1">
                {t("cancel", lang)}
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={busy || !state.text.trim()}
            onClick={() => onAsk(state.text.trim(), true)}
            className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-bold text-white disabled:opacity-50"
          >
            {busy ? t("thinking", lang) : t("getAnswer", lang)}
          </button>
        </section>
      ) : (
        <section className="flex flex-col items-center gap-4 pt-2 text-center">
          <Bi
            k={listening ? "listening" : state.s === "understanding" ? "understanding" : "tapMic"}
            lang={lang}
            big="text-2xl"
            className="items-center"
          />
          <button
            type="button"
            onClick={listening ? () => void stop() : () => void start()}
            disabled={state.s === "understanding" || busy}
            className={`flex h-28 w-28 items-center justify-center rounded-full text-white shadow-lg disabled:opacity-60 ${
              listening ? "mic-pulse bg-rec" : "bg-gold-dark"
            }`}
            aria-label={listening ? t("tapStop", lang) : t("tapMic", lang)}
          >
            <Icon name={listening ? "stop" : "mic"} size={48} />
          </button>
          {listening && (
            <>
              <div className="flex h-8 items-end gap-1" aria-hidden="true">
                {[0.5, 0.8, 1, 0.7, 0.9, 0.6, 0.4].map((f, i) => (
                  <span key={i} className="w-1.5 rounded-full bg-rec" style={{ height: `${Math.max(4, level * f * 32)}px` }} />
                ))}
              </div>
              <span className="font-mono text-lg">
                0:{String(state.seconds).padStart(2, "0")} / 0:{MAX_SECONDS}
              </span>
              <span className="text-base text-muted">{t("autoStop", lang)}</span>
            </>
          )}
          {state.s === "understanding" && <span className="animate-pulse text-base text-muted">{t("understanding", lang)}</span>}
          {(state.s === "not_heard" || state.s === "blocked" || state.s === "down") && (
            <div className="w-full rounded-2xl border border-gold-dark bg-warn-bg p-4 text-left text-lg text-warn-ink" role="alert">
              {t(state.s === "not_heard" ? "notHeard" : state.s === "blocked" ? "micBlocked" : "voiceDown", lang)}
            </div>
          )}
          {state.s === "not_heard" && <div className="w-full">{props.fallback}</div>}
          <label className="flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl border border-line px-4 text-left">
            <input type="checkbox" checked={handsFree} onChange={(e) => props.onHandsFree(e.target.checked)} className="h-6 w-6 accent-[#1B6B3A]" />
            <span className="flex flex-col">
              <span className="text-base font-bold">{t("handsFree", lang)}</span>
              <span className="text-sm text-muted">{t("handsFreeHint", lang)}</span>
            </span>
          </label>
          {state.s === "idle" && (
            <div className="flex w-full flex-col gap-2 text-left">
              <span className="text-sm font-semibold text-muted">{t("examples", lang)}:</span>
              {EXAMPLES[lang].map((q) => (
                <button
                  key={q}
                  type="button"
                  disabled={busy}
                  onClick={() => onAsk(q, false)}
                  className="min-h-12 rounded-xl border border-line bg-soft px-4 py-2 text-left text-base"
                >
                  “{q}”
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      <form
        className="mt-auto flex gap-2 border-t border-line pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          const q = typed.trim();
          if (!q) return;
          setTyped("");
          onAsk(q, false);
        }}
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={500}
          placeholder={TEXT.typeQ[lang]}
          aria-label={TEXT.typeQ[lang]}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line px-3 text-lg"
        />
        <button
          type="submit"
          disabled={busy || !typed.trim()}
          className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand text-white disabled:opacity-50"
          aria-label={t("send", lang)}
        >
          <Icon name="send" size={20} />
        </button>
      </form>
    </div>
  );
}
