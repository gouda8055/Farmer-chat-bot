"use client";

import { useEffect, useRef, useState } from "react";
import { createEndpointer } from "@/lib/audio/endpoint";
import { startRecording, type Recording } from "@/lib/audio/recorder";
import { MAX_SECONDS } from "@/lib/audio/wav";
import { playSpeech, stopSpeech, unlockAudio } from "./speech";
import { Icon, t, type Lang, type TextKey } from "./ui";

type State =
  | { s: "idle" }
  | { s: "listening"; seconds: number }
  | { s: "understanding" }
  | { s: "heard"; text: string; editing: boolean; auto: boolean }
  | { s: "not_heard" }
  | { s: "blocked" }
  | { s: "down" };

/**
 * The chat input bar: paperclip (send a document), typing box, mic and send.
 * Tapping the mic opens the full-screen "Listening…" view; it stops by itself
 * when the farmer stops talking. Then "You said: …" appears with Edit / Say again
 * before the question is sent (hands-free sends it after 3 seconds).
 */
export default function VoiceAsk(props: {
  lang: Lang;
  busy: boolean;
  placeholder: TextKey;
  autoStart?: boolean;
  /** Started by itself (hands-free), not by a tap: if the phone refuses the mic, just wait for a tap. */
  quietFail?: boolean;
  /** Changes to a new number when the app wants to listen again (hands-free, after an answer). */
  listenSignal?: number;
  handsFree: boolean;
  onAsk: (text: string, voice: boolean) => void;
  onFile?: (f: File) => void;
  fallback?: React.ReactNode;
  /** Dictation only (complaint form): a single "Say it instead" button; the heard words are handed back with onAsk. */
  micOnly?: boolean;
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
    if (busy || rec.current) return;
    // Speaking interrupts an answer that is being read out.
    stopSpeech();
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

  function cancel() {
    clearTimer();
    rec.current?.cancel();
    rec.current = null;
    setState({ s: "idle" });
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the home mic opens the chat already listening
    if (props.autoStart) void start(props.quietFail);
    return () => {
      clearTimer();
      rec.current?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the chat opens
  }, []);

  // Hands-free: listen again when the app asks (after an answer has been read out).
  const signal = props.listenSignal ?? 0;
  useEffect(() => {
    if (!signal) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- start listening when the answer finishes
    void start(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the signal changes
  }, [signal]);

  // Hands-free: "You said: …" stays on screen for 3 seconds (Edit or Cancel stops it), then it is sent.
  const autoSend = state.s === "heard" && state.auto && !state.editing && !busy;
  useEffect(() => {
    if (!autoSend) return;
    const id = setTimeout(() => {
      if (countdown > 1) setCountdown(countdown - 1);
      else if (state.s === "heard") {
        askRef.current(state.text.trim(), true);
        setState({ s: "idle" });
      }
    }, 1000);
    return () => clearTimeout(id);
  }, [autoSend, countdown, state]);

  const listening = state.s === "listening";
  const send = (text: string, voice: boolean) => {
    onAsk(text, voice);
    setState({ s: "idle" });
  };

  return (
    <div className="flex flex-col gap-3">
      {state.s === "heard" && (
        <section className="ml-auto flex w-full max-w-[92%] flex-col gap-3 rounded-2xl rounded-br-md bg-bubble p-3.5 shadow-sm">
          <span className="text-sm font-semibold text-brand-dark">{t("youSaid", lang)}:</span>
          {state.editing ? (
            <textarea
              value={state.text}
              onChange={(e) => setState({ ...state, text: e.target.value })}
              maxLength={500}
              rows={3}
              autoFocus
              className="w-full rounded-xl border border-line bg-white p-2 text-lg"
              aria-label={t("youSaid", lang)}
            />
          ) : (
            <p className="text-xl font-semibold">“{state.text}”</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setState({ ...state, editing: !state.editing, auto: false })}
              className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-white text-base font-semibold"
            >
              <Icon name="edit" size={18} color="#1E7A3C" /> {t("edit", lang)}
            </button>
            <button
              type="button"
              onClick={() => void start()}
              className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-white text-base font-semibold"
            >
              <Icon name="mic" size={18} color="#1E7A3C" /> {t("sayAgain", lang)}
            </button>
          </div>
          {autoSend && (
            <div className="flex items-center justify-between gap-3 rounded-xl bg-white/70 p-2.5 text-base font-semibold text-brand-dark" role="status">
              <span>
                {t("sendingIn", lang)} {countdown}…
              </span>
              <button type="button" onClick={() => setState({ ...state, auto: false })} className="rounded-full border border-line bg-white px-3 py-1">
                {t("cancel", lang)}
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={busy || !state.text.trim()}
            onClick={() => send(state.text.trim(), true)}
            className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-brand text-lg font-bold text-white disabled:opacity-50"
          >
            {props.micOnly ? t("useThis", lang) : busy ? t("thinking", lang) : t("getAnswer", lang)} <Icon name="next" size={18} />
          </button>
        </section>
      )}

      {state.s === "understanding" && (
        <p className="ml-auto flex items-center gap-2 rounded-2xl rounded-br-md bg-bubble px-4 py-3 text-base font-semibold text-brand-dark" role="status">
          {t("understanding", lang)}
          <TypingDots />
        </p>
      )}

      {(state.s === "not_heard" || state.s === "blocked" || state.s === "down") && (
        <div className="flex flex-col gap-2">
          <div className="rounded-2xl border border-gold-dark bg-warn-bg p-3.5 text-lg text-warn-ink" role="alert">
            {t(state.s === "not_heard" ? "notHeard" : state.s === "blocked" ? "micBlocked" : "voiceDown", lang)}
          </div>
          {state.s === "not_heard" && props.fallback}
        </div>
      )}

      {props.micOnly ? (
        <button
          type="button"
          onClick={() => void start()}
          disabled={busy || state.s === "understanding"}
          className="flex min-h-12 w-fit items-center gap-2 rounded-full bg-brand px-5 text-base font-bold text-white shadow disabled:opacity-60"
        >
          <Icon name="mic" size={20} /> {t("speakInstead", lang)}
        </button>
      ) : (
      <form
        className="flex items-center gap-2 rounded-full border border-line bg-white p-1.5 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const q = typed.trim();
          if (!q) return;
          setTyped("");
          send(q, false);
        }}
      >
        {props.onFile && (
          <label
            className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted hover:bg-mint ${busy ? "pointer-events-none opacity-50" : ""}`}
            aria-label={t("attach", lang)}
            title={t("attach", lang)}
          >
            <Icon name="clip" size={22} />
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) props.onFile?.(f);
              }}
            />
          </label>
        )}
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          maxLength={500}
          placeholder={t(props.placeholder, lang)}
          aria-label={t(props.placeholder, lang)}
          className={`min-h-11 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted/70 ${props.onFile ? "" : "pl-3"}`}
        />
        <button
          type="button"
          onClick={() => void start()}
          disabled={busy || state.s === "understanding"}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-white shadow disabled:opacity-60"
          aria-label={t("tapMic", lang)}
        >
          <Icon name="mic" size={24} />
        </button>
        <button
          type="submit"
          disabled={busy || !typed.trim()}
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-leaf text-white shadow disabled:opacity-40"
          aria-label={t("send", lang)}
        >
          <Icon name="send" size={20} />
        </button>
      </form>
      )}

      {listening && <Listening lang={lang} seconds={state.seconds} level={level} onStop={() => void stop()} onCancel={cancel} />}
    </div>
  );
}

/** Full-screen "Listening…" view: big mic with rings, timer, cancel, wave. */
function Listening(props: { lang: Lang; seconds: number; level: number; onStop: () => void; onCancel: () => void }) {
  const { lang } = props;
  const mm = (n: number) => `00:${String(n).padStart(2, "0")}`;
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-6 overflow-hidden bg-gradient-to-b from-[#1b4d2b]/95 via-[#163f24]/95 to-[#0f2e19]/95 text-white backdrop-blur-sm" role="dialog" aria-modal="true" aria-label={t("listeningNow", lang)}>
      <div className="relative flex h-56 w-56 items-center justify-center">
        {["", "ring-2", "ring-3"].map((c) => (
          <span key={c} className={`ring absolute inset-0 rounded-full border-2 border-leaf/70 ${c}`} />
        ))}
        <span
          className="absolute rounded-full bg-leaf/25 transition-all duration-150"
          style={{ inset: `${Math.max(8, 36 - props.level * 40)}px` }}
        />
        <button
          type="button"
          onClick={props.onStop}
          className="relative flex h-32 w-32 items-center justify-center rounded-full bg-gradient-to-b from-[#3f9a4a] to-brand shadow-2xl"
          aria-label={t("tapStop", lang)}
        >
          <Icon name="mic" size={56} />
        </button>
      </div>
      <div className="flex flex-col items-center gap-1 text-center">
        <span className="text-2xl font-bold">{t("listeningNow", lang)}</span>
        <span className="font-mono text-lg text-white/85">
          {mm(props.seconds)} / {mm(MAX_SECONDS)}
        </span>
        <span className="mt-1 max-w-xs text-sm text-white/70">{t("autoStop", lang)}</span>
      </div>
      <button
        type="button"
        onClick={props.onCancel}
        className="flex min-h-12 items-center gap-2 rounded-full border border-white/40 bg-white/10 px-6 text-lg font-semibold"
      >
        <Icon name="close" size={20} /> {t("cancelRec", lang)}
      </button>
      <svg viewBox="0 0 800 120" preserveAspectRatio="none" aria-hidden="true" className="wave absolute bottom-0 left-0 h-28 w-[200%]">
        <path d="M0 70 Q100 30 200 70 T400 70 T600 70 T800 70 V120 H0z" fill="#5aa83a" opacity="0.35" />
        <path d="M0 85 Q100 55 200 85 T400 85 T600 85 T800 85 V120 H0z" fill="#5aa83a" opacity="0.5" />
      </svg>
    </div>
  );
}

export function TypingDots() {
  return (
    <span className="inline-flex gap-1" aria-hidden="true">
      <span className="dot h-2 w-2 rounded-full bg-brand" />
      <span className="dot h-2 w-2 rounded-full bg-brand" />
      <span className="dot h-2 w-2 rounded-full bg-brand" />
    </span>
  );
}
