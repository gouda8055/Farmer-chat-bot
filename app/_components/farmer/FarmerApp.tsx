"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AskReply, PublicAnswer } from "@/lib/ladder/api";
import type { Menu } from "@/lib/ladder/menu";
import type { Choice, FollowUp, Section } from "@/lib/ladder/types";
import AudioBar from "./AudioBar";
import { ComplaintForm, ComplaintStatusView } from "./Complaints";
import { addHistory, LOCAL_KEYS, loadHistory, searchHistory } from "./history";
import { prepareDocument } from "./photo";
import { playSpeech, sessionId, stopSpeech, unlockAudio } from "./speech";
import { Bi, Brand, Fields, Icon, Logo, t, telHref, TEXT, type Lang, type TextKey } from "./ui";
import VoiceAsk, { TypingDots } from "./VoiceAsk";
import Weather from "./Weather";

/**
 * The farmer's app, "Raitha Mitra" design: home with greeting and tiles, a chat
 * conversation (farmer's bubbles on the right, answers on the left), a full-screen
 * listening view, and a green sidebar on big screens. Every answer still comes
 * from /api/ask (published cards only) — this file only changes how it looks.
 */

type Reply = { answer: PublicAnswer; answerId: string | null; voice: boolean; step: number; docText?: string };
type Turn = { id: number; q: string | null; reply: Reply };
type Soon = "prices";
type Screen =
  | { name: "home" }
  | { name: "crops" }
  | { name: "schemes" }
  | { name: "chat"; listen?: boolean }
  | { name: "soon"; what: Soon }
  | { name: "complaint" }
  | { name: "weather" }
  | { name: "status"; ticket?: string }
  | { name: "history" };
type IconName = Parameters<typeof Icon>[0]["name"];

const CONSENT_VERSION = "v1";
const CONTEXT_MINUTES = 30;
const KCC = { name: "Kisan Call Centre", number: "1800-180-1551" };
const SOON_ICON: Record<Soon, IconName> = { prices: "chart" };

const EXAMPLES: Record<Lang, string[]> = {
  kn: ["ಕಡಲೆ ಗಿಡ ಒಣಗುತ್ತಿದೆ", "ಕಿಸಾನ್ ಕ್ರೆಡಿಟ್ ಕಾರ್ಡ್ ಬಡ್ಡಿ ಎಷ್ಟು?", "ಮಣ್ಣು ಪರೀಕ್ಷೆ ಹೇಗೆ ಮಾಡಿಸುವುದು?"],
  en: ["My chickpea plants are drying", "What is the interest on Kisan Credit Card?", "How do I get a soil test?"],
};

let turnId = 0;
const now = () => Date.now();
/** The follow-up context, if it is still recent enough to use. */
function fresh<T extends { at: number }>(c: T | null): T | null {
  return c && now() - c.at < CONTEXT_MINUTES * 60_000 ? c : null;
}

export default function FarmerApp() {
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState<Lang>("kn");
  const [consented, setConsented] = useState(false);
  const [stack, setStack] = useState<Screen[]>([{ name: "home" }]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [listenSignal, setListenSignal] = useState(0);
  const [docState, setDocState] = useState<null | "reading" | "docTooBig" | "docWrongType" | "docFailed">(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [last, setLast] = useState<Reply | null>(null);
  // What the last answer was about, so the next question can be a follow-up. Forgotten after 30 minutes or on Home.
  const [context, setContext] = useState<{ value: FollowUp; at: number } | null>(null);
  const screen = stack[stack.length - 1];
  const helpline = menu?.helpline ?? KCC;
  const chatEnd = useRef<HTMLDivElement | null>(null);

  // Saved choices, read once after the page loads.
  useEffect(() => {
    const l = localStorage.getItem("fab_lang");
    /* eslint-disable react-hooks/set-state-in-effect -- read saved choices once, after the page loads */
    if (l === "kn" || l === "en") setLang(l);
    setConsented(localStorage.getItem("fab_consent") === CONSENT_VERSION);
    setHandsFree(localStorage.getItem("fab_handsfree") === "1");
    try {
      const saved = localStorage.getItem("fab_last");
      if (saved) setLast(JSON.parse(saved) as Reply);
    } catch {
      localStorage.removeItem("fab_last");
    }
    setReady(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  useEffect(() => {
    if (!consented) return;
    let live = true;
    fetch(`/api/menu?lang=${lang}`)
      .then((r) => (r.ok ? (r.json() as Promise<Menu>) : null))
      .then((m) => live && setMenu(m))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [lang, consented]);

  // The phone's back button goes back one screen.
  useEffect(() => {
    const onPop = () => {
      stopSpeech();
      setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // New messages scroll into view.
  useEffect(() => {
    if (screen.name === "chat") chatEnd.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, pending, docState, screen.name]);

  const go = useCallback((next: Screen) => {
    stopSpeech();
    setFailed(false);
    window.history.pushState({ farmer: true }, "");
    setStack((s) => [...s, next]);
    window.scrollTo(0, 0);
  }, []);

  /** Open the chat (once): later questions stay on it. */
  const toChat = useCallback(() => {
    setStack((s) => {
      if (s[s.length - 1].name === "chat") return s;
      window.history.pushState({ farmer: true }, "");
      return [...s, { name: "chat" }];
    });
  }, []);

  const goHome = useCallback(() => {
    stopSpeech();
    setFailed(false);
    setContext(null);
    setTurns([]);
    setStack([{ name: "home" }]);
  }, []);

  const back = () => window.history.back();

  function newTopic() {
    stopSpeech();
    setContext(null);
    setTurns([]);
  }

  function showReply(q: string | null, reply: Reply, replaceAll = false) {
    const turn = { id: ++turnId, q, reply };
    setTurns((ts) => (replaceAll ? [turn] : [...ts, turn]));
  }

  async function ask(body: { text?: string; choice?: Choice; label?: string; voice?: boolean }, opts: { step?: number } = {}) {
    if (busy) return;
    // Runs inside the farmer's tap: lets the phone play the answer aloud later.
    unlockAudio();
    stopSpeech();
    const q = body.text ?? body.label ?? null;
    // A question from the menus starts a new conversation; typed/spoken ones continue it.
    const fromMenu = screen.name !== "chat";
    if (fromMenu && !body.text) setTurns([]);
    setBusy(true);
    setFailed(false);
    setPending(q);
    toChat();
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId(), language: lang, ...body, ...(body.text ? { previous: fresh(context)?.value ?? null } : {}) }),
      });
      const data = (await res.json()) as AskReply;
      if (!("answer" in data)) throw new Error(data.error);
      setContext(data.answer.context ? { value: data.answer.context, at: now() } : null);
      const reply: Reply = { answer: data.answer, answerId: data.answer_id, voice: !!body.voice, step: opts.step ?? 1 };
      if (reply.answer.kind !== "question" && reply.answer.kind !== "choices") {
        addHistory({ at: new Date().toISOString(), question: q ?? data.answer.title, answer: data.answer, answerId: data.answer_id });
        setLast(reply);
        localStorage.setItem("fab_last", JSON.stringify({ ...reply, voice: false }));
      }
      showReply(q, reply);
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
      setBusy(false);
    }
  }

  /** "Read a document": photo or PDF -> Sarvam Vision -> short explanation. */
  async function readDocument(file: File) {
    if (busy) return;
    unlockAudio();
    stopSpeech();
    setFailed(false);
    toChat();
    if (!/^(image\/|application\/pdf)/.test(file.type)) return setDocState("docWrongType");
    setBusy(true);
    setDocState("reading");
    try {
      const blob = await prepareDocument(file);
      if (blob.size > 5 * 1024 * 1024) return setDocState("docTooBig");
      const form = new FormData();
      form.append("file", blob, file.name || "document");
      form.append("language", lang);
      form.append("session_id", sessionId());
      const res = await fetch("/api/doc", { method: "POST", body: form });
      if (res.status === 413) return setDocState("docTooBig");
      if (res.status === 415) return setDocState("docWrongType");
      const data = (await res.json()) as AskReply & { document_text?: string };
      if (!("answer" in data)) return setDocState("docFailed");
      setDocState(null);
      setContext(data.answer.context ? { value: data.answer.context, at: now() } : null);
      const reply: Reply = { answer: data.answer, answerId: data.answer_id, voice: false, step: 1, docText: data.document_text };
      addHistory({ at: new Date().toISOString(), question: `📄 ${t("docSent", lang)}`, answer: data.answer, answerId: data.answer_id });
      setLast(reply);
      showReply(`📄 ${file.name || t("docSent", lang)}`, reply);
    } catch {
      setDocState("docFailed");
    } finally {
      setBusy(false);
    }
  }

  function openOld(q: string, reply: Reply) {
    setContext(null);
    showReply(q, { ...reply, voice: false }, true);
    go({ name: "chat" });
  }

  function chooseLang(l: Lang) {
    setLang(l);
    localStorage.setItem("fab_lang", l);
  }

  function toggleHandsFree(on: boolean) {
    setHandsFree(on);
    localStorage.setItem("fab_handsfree", on ? "1" : "0");
  }

  if (!ready) return <div className="min-h-dvh" />;

  if (!consented) {
    return (
      <Welcome
        lang={lang}
        languages={["kn", "en"]}
        onLang={chooseLang}
        onDone={() => {
          localStorage.setItem("fab_consent", CONSENT_VERSION);
          setConsented(true);
        }}
      />
    );
  }

  const languages = (menu?.languages ?? ["kn", "en"]) as Lang[];
  const fallback = (
    <div className="grid gap-2">
      <BigChoice icon="leaf" k="cropProblem" lang={lang} onClick={() => go({ name: "crops" })} />
      <BigChoice icon="bank" k="schemes" lang={lang} onClick={() => go({ name: "schemes" })} />
      <a href={telHref(helpline.number)} className="flex min-h-14 items-center gap-3 rounded-2xl bg-brand px-4 text-lg font-bold text-white">
        <Icon name="phone" /> {helpline.name} · {helpline.number}
      </a>
    </div>
  );

  const composer = (key: string, placeholder: TextKey, extra: { autoStart?: boolean } = {}) => (
    <VoiceAsk
      key={key}
      lang={lang}
      busy={busy}
      placeholder={placeholder}
      autoStart={extra.autoStart}
      listenSignal={screen.name === "chat" ? listenSignal : 0}
      quietFail={false}
      handsFree={handsFree}
      onAsk={(text, voice) => void ask({ text, voice })}
      onFile={(f) => void readDocument(f)}
      fallback={fallback}
    />
  );

  let body: React.ReactNode;
  let title: React.ReactNode = null;
  switch (screen.name) {
    case "home":
      body = (
        <Home
          lang={lang}
          languages={languages}
          onLang={chooseLang}
          go={go}
          last={last}
          onLast={() => last && openOld(last.answer.title, last)}
          helpline={helpline}
          composer={composer("home", "typeHere")}
        />
      );
      break;
    case "crops":
      title = <Bi k="cropProblem" lang={lang} big="text-lg" />;
      body = (
        <Crops
          lang={lang}
          menu={menu}
          busy={busy}
          onCrop={(id, label) => void ask({ choice: { kind: "tree", tree_id: null, next: `set_crop:${id}` }, label })}
          onCard={(id, label) => void ask({ choice: { kind: "card", card_type: "disease", card_id: id }, label })}
          onVoice={() => go({ name: "chat", listen: true })}
        />
      );
      break;
    case "schemes":
      title = <Bi k="schemes" lang={lang} big="text-lg" />;
      body = <Schemes lang={lang} menu={menu} busy={busy} onPick={(id, label) => void ask({ choice: { kind: "card", card_type: "scheme", card_id: id }, label })} />;
      break;
    case "history":
      title = <Bi k="history" lang={lang} big="text-lg" />;
      body = (
        <History
          lang={lang}
          onOpen={(e) => openOld(e.question, { answer: e.answer, answerId: e.answerId, voice: false, step: 1 })}
          onDeleted={() => {
            setLast(null);
            setContext(null);
            setTurns([]);
          }}
        />
      );
      break;
    case "weather":
      title = <Bi k="weather" lang={lang} big="text-lg" />;
      body = <Weather lang={lang} helpline={helpline} />;
      break;
    case "complaint":
      title = <Bi k="complaint" lang={lang} big="text-lg" />;
      body = <ComplaintForm lang={lang} helpline={helpline} onStatus={(ticket) => go({ name: "status", ticket })} />;
      break;
    case "status":
      title = <Bi k="status" lang={lang} big="text-lg" />;
      body = <ComplaintStatusView key={screen.ticket ?? "status"} lang={lang} initial={screen.ticket} />;
      break;
    case "soon":
      title = <Bi k={screen.what} lang={lang} big="text-lg" />;
      body = <ComingSoon lang={lang} helpline={helpline} what={screen.what} />;
      break;
    case "chat": {
      title = <Brand lang={lang} size={36} />;
      const lastTurn = turns[turns.length - 1];
      body = (
        <div className="flex flex-1 flex-col">
          <div className="flex items-center justify-between gap-2 pb-3">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-full bg-white px-3 text-sm font-semibold shadow-sm" title={t("handsFreeHint", lang)}>
              <input type="checkbox" checked={handsFree} onChange={(e) => toggleHandsFree(e.target.checked)} className="h-5 w-5 accent-[#1E7A3C]" />
              {t("handsFree", lang)}
            </label>
            {turns.length > 0 && (
              <button type="button" onClick={newTopic} className="min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-brand-dark shadow-sm">
                + {t("newTopic", lang)}
              </button>
            )}
          </div>
          <div className="flex flex-1 flex-col gap-4 pb-4">
            {turns.length === 0 && !pending && !docState && (
              <BotBubble>
                <p className="text-lg font-semibold">{t("greeting", lang)}</p>
                <p className="text-base text-muted">{t("chatEmpty", lang)}</p>
                <div className="mt-1 flex flex-col gap-2">
                  <span className="text-sm font-semibold text-muted">{t("examples", lang)}:</span>
                  {EXAMPLES[lang].map((q) => (
                    <button
                      key={q}
                      type="button"
                      disabled={busy}
                      onClick={() => void ask({ text: q })}
                      className="min-h-11 rounded-2xl bg-mint px-4 py-2 text-left text-base font-medium text-brand-dark"
                    >
                      “{q}”
                    </button>
                  ))}
                </div>
              </BotBubble>
            )}
            {turns.map((turn) => (
              <div key={turn.id} className="flex flex-col gap-3">
                {turn.q && <UserBubble lang={lang}>{turn.q}</UserBubble>}
                <ReplyBubble
                  reply={turn.reply}
                  latest={turn === lastTurn}
                  lang={lang}
                  helpline={helpline}
                  busy={busy}
                  onPick={(choice, label) => void ask({ choice, label }, { step: turn.reply.step + 1 })}
                  onRestart={() => go({ name: "crops" })}
                  onEnded={handsFree && turn === lastTurn && turn.reply.voice ? () => setListenSignal((n) => n + 1) : undefined}
                />
              </div>
            ))}
            {pending && <UserBubble lang={lang}>{pending}</UserBubble>}
            {(pending !== null || (busy && docState !== "reading")) && (
              <BotBubble>
                <span className="flex items-center gap-2 text-base font-semibold text-brand-dark" role="status">
                  {t("thinking", lang)} <TypingDots />
                </span>
              </BotBubble>
            )}
            {docState === "reading" && (
              <BotBubble>
                <span className="flex items-center gap-2 text-base font-semibold text-brand-dark" role="status">
                  {t("readingDoc", lang)} <TypingDots />
                </span>
              </BotBubble>
            )}
            {docState && docState !== "reading" && (
              <p className="rounded-2xl bg-warn-bg p-3.5 text-base text-warn-ink" role="alert">
                {t(docState, lang)}
              </p>
            )}
            {failed && <ErrorNote lang={lang} helpline={helpline} />}
            <div ref={chatEnd} />
          </div>
          <div className="sticky bottom-0 -mx-4 bg-gradient-to-t from-[#f3f7ee] via-[#f3f7ee] to-transparent px-4 pb-4 pt-3">
            {composer(`chat-${stack.length}`, turns.length ? "askNext" : "typeHere", { autoStart: screen.listen })}
          </div>
        </div>
      );
      break;
    }
  }

  const page = screen.name;
  return (
    <div className="flex min-h-dvh w-full">
      <Sidebar lang={lang} page={page} soon={screen.name === "soon" ? screen.what : null} go={go} goHome={goHome} helpline={helpline} />
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="hidden items-center justify-end gap-3 px-8 pt-5 lg:flex">
          <LangToggle lang={lang} languages={languages} onLang={chooseLang} />
        </div>
        <div className={`mx-auto flex w-full flex-1 flex-col ${page === "home" ? "max-w-md lg:max-w-3xl" : "max-w-md lg:max-w-3xl"}`}>
          {page !== "home" && (
            <header className="sticky top-0 z-10 flex min-h-16 items-center gap-2 bg-[#f3f7ee]/95 px-3 backdrop-blur lg:static lg:bg-transparent">
              <button type="button" onClick={back} className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm" aria-label={t("back", lang)}>
                <Icon name="back" size={22} />
              </button>
              <div className="min-w-0 flex-1">{title}</div>
            </header>
          )}
          <main className="flex flex-1 flex-col gap-4 px-4 pb-4 pt-2">
            {failed && page !== "chat" && <ErrorNote lang={lang} helpline={helpline} />}
            {body}
          </main>
        </div>
      </div>
    </div>
  );
}

// ---------- layout parts ----------

function Sidebar(props: { lang: Lang; page: Screen["name"]; soon: Soon | null; go: (s: Screen) => void; goHome: () => void; helpline: { name: string; number: string } }) {
  const { lang, page, go } = props;
  const items: { icon: IconName; k: TextKey; active: boolean; onClick: () => void }[] = [
    { icon: "home", k: "home", active: page === "home", onClick: props.goHome },
    { icon: "mic", k: "chat", active: page === "chat", onClick: () => go({ name: "chat" }) },
    { icon: "leaf", k: "cropProblem", active: page === "crops", onClick: () => go({ name: "crops" }) },
    { icon: "cloud", k: "weather", active: page === "weather", onClick: () => go({ name: "weather" }) },
    { icon: "chart", k: "prices", active: props.soon === "prices", onClick: () => go({ name: "soon", what: "prices" }) },
    { icon: "bank", k: "schemes", active: page === "schemes", onClick: () => go({ name: "schemes" }) },
    { icon: "headset", k: "complaint", active: page === "complaint", onClick: () => go({ name: "complaint" }) },
    { icon: "clipboard", k: "status", active: page === "status", onClick: () => go({ name: "status" }) },
    { icon: "list", k: "history", active: page === "history", onClick: () => go({ name: "history" }) },
  ];
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-hidden bg-gradient-to-b from-brand to-brand-dark text-white lg:flex">
      <div className="flex justify-center px-4 py-6">
        <span className="rounded-2xl bg-white/95 px-3 py-2">
          <Brand lang={lang} size={44} />
        </span>
      </div>
      <nav className="flex flex-col gap-1 px-3" aria-label={t("menuTitle", lang)}>
        {items.map((it) => (
          <button
            key={it.k}
            type="button"
            onClick={it.onClick}
            aria-current={it.active ? "page" : undefined}
            className={`flex min-h-12 items-center gap-3 rounded-xl px-3 text-left text-base font-semibold ${it.active ? "bg-white/20" : "hover:bg-white/10"}`}
          >
            <Icon name={it.icon} size={20} />
            {t(it.k, lang)}
          </button>
        ))}
      </nav>
      <div className="mt-auto flex flex-col gap-3 px-4 pb-4">
        <a href={telHref(props.helpline.number)} className="flex min-h-12 items-center gap-2 rounded-xl bg-white/15 px-3 text-sm font-semibold">
          <Icon name="phone" size={18} /> {props.helpline.name}: {props.helpline.number}
        </a>
        <p className="text-xs text-white/70">{t("notGov", lang)}</p>
      </div>
      <Fields className="h-28 w-full opacity-90" />
    </aside>
  );
}

function LangToggle({ lang, languages, onLang }: { lang: Lang; languages: Lang[]; onLang: (l: Lang) => void }) {
  const names: Record<Lang, string> = { kn: "ಕನ್ನಡ", en: "English" };
  return (
    <div className="flex rounded-full bg-white p-1 shadow-sm" role="radiogroup" aria-label="Language">
      {languages.map((l) => (
        <button
          key={l}
          type="button"
          role="radio"
          aria-checked={lang === l}
          onClick={() => onLang(l)}
          className={`min-h-9 rounded-full px-4 text-sm font-bold ${lang === l ? "bg-brand text-white" : "text-muted"}`}
        >
          {names[l]}
        </button>
      ))}
    </div>
  );
}

function BotBubble({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Logo size={34} />
      <div className="flex min-w-0 max-w-[88%] flex-col gap-3 rounded-2xl rounded-tl-md bg-white p-4 shadow-sm">{children}</div>
    </div>
  );
}

function UserBubble({ lang, children }: { lang: Lang; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-end gap-2">
      <p className="max-w-[80%] rounded-2xl rounded-tr-md bg-bubble px-4 py-3 text-lg font-medium text-ink shadow-sm">{children}</p>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-dark text-white" aria-label={t("you", lang)}>
        <Icon name="user" size={18} />
      </span>
    </div>
  );
}

function ErrorNote({ lang, helpline }: { lang: Lang; helpline: { number: string } }) {
  return (
    <div className="rounded-2xl border border-gold-dark bg-warn-bg p-4 text-lg text-warn-ink" role="alert">
      {t("error", lang)}{" "}
      <a className="font-bold underline" href={telHref(helpline.number)}>
        {helpline.number}
      </a>
    </div>
  );
}

// ---------- screens ----------

function Welcome(props: { lang: Lang; languages: Lang[]; onLang: (l: Lang) => void; onDone: () => void }) {
  const { lang } = props;
  const [agree, setAgree] = useState(false);
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-5 py-6">
      <div className="flex flex-col items-center gap-2 text-center">
        <Brand lang={lang} size={64} />
        <p className="text-sm text-muted">{t("tagline", lang)}</p>
      </div>
      <div className="relative overflow-hidden rounded-3xl shadow-sm">
        <Fields className="h-32 w-full" />
        <span className="absolute left-4 top-4 text-2xl font-extrabold text-brand-dark">{t("greeting", lang)}</span>
      </div>
      <Bi k="chooseLang" lang={lang} big="text-2xl" />
      <div className="grid grid-cols-2 gap-3" role="radiogroup">
        {props.languages.map((l) => (
          <button
            key={l}
            type="button"
            role="radio"
            aria-checked={lang === l}
            onClick={() => props.onLang(l)}
            className={`flex min-h-16 items-center justify-center rounded-2xl border-2 text-xl font-bold shadow-sm ${
              lang === l ? "border-brand bg-mint text-brand-dark" : "border-transparent bg-white"
            }`}
          >
            {l === "kn" ? "ಕನ್ನಡ" : "English"}
          </button>
        ))}
      </div>
      <section className="flex flex-col gap-3 rounded-3xl bg-white p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("consentTitle", lang)}</h2>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              void playSpeech({ ui_key: "consent", language: lang }).catch(() => undefined);
            }}
            className="flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-3 text-sm font-bold text-brand-dark"
          >
            <Icon name="speaker" size={18} color="#1E7A3C" /> {t("listen", lang)}
          </button>
        </div>
        <p className="text-base leading-relaxed">{t("consentBody", lang)}</p>
        <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-6 w-6 accent-[#1E7A3C]" />
          {t("agree", lang)}
        </label>
      </section>
      <button
        type="button"
        disabled={!agree}
        onClick={() => {
          stopSpeech();
          props.onDone();
        }}
        className="flex min-h-14 items-center justify-center gap-2 rounded-full bg-brand text-lg font-bold text-white shadow disabled:opacity-40"
      >
        {t("continue", lang)} <Icon name="next" size={20} />
      </button>
      <p className="text-center text-sm text-muted">{t("notGov", lang)}</p>
    </div>
  );
}

function Home(props: {
  lang: Lang;
  languages: Lang[];
  onLang: (l: Lang) => void;
  go: (s: Screen) => void;
  last: Reply | null;
  onLast: () => void;
  helpline: { name: string; number: string };
  composer: React.ReactNode;
}) {
  const { lang, go } = props;
  function shareApp() {
    const text = `${t("shareApp", lang)} ${window.location.origin}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }
  return (
    <>
      <div className="flex items-center justify-between gap-2 pt-2 lg:hidden">
        <Brand lang={lang} size={48} />
        <a href={telHref(props.helpline.number)} className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-brand shadow-sm" aria-label={t("help", lang)}>
          <Icon name="phone" size={20} />
        </a>
      </div>
      <section className="relative overflow-hidden rounded-3xl bg-white shadow-sm">
        <Fields className="h-40 w-full sm:h-48" />
        <div className="absolute inset-x-0 top-0 flex flex-col gap-1 p-5">
          <span className="text-[26px] font-extrabold leading-tight text-brand-dark">{t("greeting", lang)}</span>
          <span className="max-w-[70%] text-base font-medium text-ink/80">{t("greetingSub", lang)}</span>
        </div>
      </section>
      <div className="grid grid-cols-3 gap-3">
        <Tile icon="leaf" k="cropProblem" lang={lang} primary onClick={() => go({ name: "crops" })} />
        <Tile icon="cloud" k="weather" lang={lang} onClick={() => go({ name: "weather" })} />
        <Tile icon="chart" k="prices" lang={lang} onClick={() => go({ name: "soon", what: "prices" })} />
        <Tile icon="bank" k="schemes" lang={lang} onClick={() => go({ name: "schemes" })} />
        <Tile icon="headset" k="complaint" lang={lang} onClick={() => go({ name: "complaint" })} />
        <Tile icon="clipboard" k="status" lang={lang} onClick={() => go({ name: "status" })} />
      </div>
      {props.composer}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => go({ name: "history" })} className="flex min-h-11 items-center gap-2 rounded-full bg-white px-4 text-sm font-semibold text-brand-dark shadow-sm">
          <Icon name="list" size={18} /> {t("history", lang)}
        </button>
        {props.last && (
          <button type="button" onClick={props.onLast} className="flex min-h-11 min-w-0 max-w-full items-center gap-2 rounded-full bg-white px-4 text-left text-sm font-semibold text-brand-dark shadow-sm">
            <span className="truncate">
              {t("recent", lang)}: {props.last.answer.title}
            </span>
            <Icon name="next" size={16} className="shrink-0" />
          </button>
        )}
      </div>
      <div className="mt-auto flex flex-col items-center gap-3 pt-2">
        <div className="lg:hidden">
          <LangToggle lang={lang} languages={props.languages} onLang={props.onLang} />
        </div>
        <button type="button" onClick={shareApp} className="flex min-h-11 items-center gap-2 rounded-full bg-[#1f9d55] px-5 text-sm font-bold text-white shadow">
          <Icon name="whatsapp" size={18} /> {t("shareWa", lang)}
        </button>
        <p className="text-center text-xs text-muted">{t("notGov", lang)}</p>
      </div>
    </>
  );
}

function Crops(props: {
  lang: Lang;
  menu: Menu | null;
  busy: boolean;
  onCrop: (id: string, label: string) => void;
  onCard: (id: string, label: string) => void;
  onVoice: () => void;
}) {
  const { lang, menu } = props;
  if (!menu) return <p className="animate-pulse text-muted">{t("loading", lang)}</p>;
  return (
    <>
      <Bi k="tapCrop" lang={lang} big="text-2xl" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {menu.crops.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={props.busy}
            onClick={() => props.onCrop(c.id, c.name)}
            className="flex min-h-28 flex-col items-start justify-between rounded-2xl bg-white p-3.5 text-left shadow-sm disabled:opacity-60"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-mint text-lg font-bold text-brand">
              {c.name_en.charAt(0).toUpperCase()}
            </span>
            <span className="flex flex-col">
              <span className="text-lg font-bold">{c.name}</span>
              {lang !== "en" && <span className="text-[13px] text-muted">{c.name_en}</span>}
            </span>
          </button>
        ))}
      </div>
      {menu.any_crop.length > 0 && (
        <section className="flex flex-col gap-2">
          <Bi k="anyCrop" lang={lang} big="text-base" />
          {menu.any_crop.map((p) => (
            <button
              key={p.id}
              type="button"
              disabled={props.busy}
              onClick={() => props.onCard(p.id, p.name)}
              className="flex min-h-12 items-center justify-between gap-2 rounded-2xl bg-white px-4 py-2 text-left shadow-sm disabled:opacity-60"
            >
              <span className="flex flex-col">
                <span className="text-base font-semibold">{p.name}</span>
                {lang !== "en" && <span className="text-[13px] text-muted">{p.name_en}</span>}
              </span>
              <Icon name="next" size={18} />
            </button>
          ))}
        </section>
      )}
      <button type="button" onClick={props.onVoice} className="flex items-center justify-between gap-3 rounded-2xl bg-white p-4 text-left shadow-sm">
        <Bi k="otherCrop" lang={lang} big="text-base" />
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand text-white">
          <Icon name="mic" size={24} />
        </span>
      </button>
    </>
  );
}

/** One answer from the bot, as a chat bubble: question steps, choices or a full answer. */
function ReplyBubble(props: {
  reply: Reply;
  latest: boolean;
  lang: Lang;
  helpline: { name: string; number: string };
  busy: boolean;
  onPick: (c: Choice, label: string) => void;
  onRestart: () => void;
  onEnded?: () => void;
}) {
  const { reply, lang, latest } = props;
  const a = reply.answer;
  const disabled = props.busy || !latest;

  if (a.kind === "question") {
    const hasNotSure = a.buttons.some((b) => b.choice.kind === "tree" && b.choice.next === "escalate");
    const treeId = a.buttons.find((b) => b.choice.kind === "tree")?.choice;
    const buttons = [...a.buttons];
    if (!hasNotSure && treeId && treeId.kind === "tree") {
      buttons.push({ label: t("notSure", lang), choice: { kind: "tree", tree_id: treeId.tree_id, next: "escalate" } });
    }
    return (
      <BotBubble>
        <span className="text-sm font-semibold text-muted">
          {t("question", lang)} {reply.step}
        </span>
        <h2 className="text-xl font-bold leading-snug">{a.title}</h2>
        {reply.answerId && (
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              void playSpeech({ session_id: sessionId(), answer_id: reply.answerId! }).catch(() => undefined);
            }}
            className="flex min-h-11 w-fit items-center gap-1.5 rounded-full bg-mint px-4 text-sm font-bold text-brand-dark"
          >
            <Icon name="speaker" size={18} color="#1E7A3C" /> {t("hearQuestion", lang)}
          </button>
        )}
        <div className="grid gap-2">
          {buttons.map((b, i) => (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => props.onPick(b.choice, b.label)}
              className={`min-h-12 rounded-full px-4 text-lg font-bold disabled:opacity-50 ${i === 0 ? "bg-brand text-white" : "border-2 border-brand bg-white text-brand-dark"}`}
            >
              {b.label}
            </button>
          ))}
        </div>
        {latest && (
          <button type="button" onClick={props.onRestart} className="min-h-11 w-fit text-base font-semibold text-brand underline">
            {t("startAgain", lang)}
          </button>
        )}
      </BotBubble>
    );
  }

  if (a.kind === "choices") {
    return (
      <BotBubble>
        <h2 className="text-xl font-bold leading-snug">{a.title}</h2>
        <div className="grid gap-2">
          {a.buttons.map((b, i) => (
            <button
              key={i}
              type="button"
              disabled={disabled}
              onClick={() => props.onPick(b.choice, b.label)}
              className="flex min-h-12 items-center justify-between gap-2 rounded-2xl bg-mint px-4 py-2 text-left text-lg font-semibold text-brand-dark disabled:opacity-50"
            >
              {b.label}
              <Icon name="next" size={18} />
            </button>
          ))}
        </div>
      </BotBubble>
    );
  }

  return <AnswerBubble {...props} />;
}

function AnswerBubble(props: {
  reply: Reply;
  latest: boolean;
  lang: Lang;
  helpline: { name: string; number: string };
  busy: boolean;
  onPick: (c: Choice, label: string) => void;
  onEnded?: () => void;
}) {
  const { reply, lang, helpline } = props;
  const a = reply.answer;
  const [rated, setRated] = useState(false);

  async function rate(rating: "helpful" | "not_helpful") {
    setRated(true);
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session_id: sessionId(), answer_id: reply.answerId, rating }),
    }).catch(() => undefined);
  }

  // General AI advice keeps its source in the record (for admins) but does not show it (owner's decision, 9 Dec 2026).
  const shownSources = a.sources.filter((s) => s.card_type !== "ai");

  function share() {
    const lines = [a.title, ...a.sections.flatMap((s) => [s.heading ?? "", ...s.items]).filter(Boolean)];
    const src = shownSources.map((s) => `${t("source", lang)}: ${s.source_name}${s.last_verified ? ` (${t("verified", lang)} ${s.last_verified})` : ""}`);
    const text = [...lines, ...src, "", `${TEXT.app[lang]} · ${window.location.origin}`].join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  return (
    <BotBubble>
      <h2 className={`text-xl font-bold leading-snug ${a.escalated ? "text-warn-ink" : "text-ink"}`}>{a.title}</h2>
      {a.sections.map((s, i) => (
        <SectionView key={i} s={s} />
      ))}
      {reply.docText && (
        <details className="rounded-2xl bg-soft p-3">
          <summary className="cursor-pointer text-base font-semibold">{t("docText", lang)}</summary>
          <p className="mt-2 whitespace-pre-line text-base text-muted">{reply.docText}</p>
        </details>
      )}
      {a.buttons.length > 0 && (
        <div className="grid gap-2">
          {a.buttons.map((b, i) => (
            <button
              key={i}
              type="button"
              disabled={props.busy || !props.latest}
              onClick={() => props.onPick(b.choice, b.label)}
              className="flex min-h-12 items-center justify-between gap-2 rounded-full border-2 border-brand bg-white px-4 py-2 text-left text-base font-bold text-brand-dark disabled:opacity-50"
            >
              {b.label}
              <Icon name="next" size={18} />
            </button>
          ))}
        </div>
      )}
      {shownSources.length > 0 && (
        <ul className="flex flex-col gap-1 border-t border-line pt-3 text-sm text-muted">
          {shownSources.map((s, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <Icon name="check" size={16} color="#1E7A3C" className="mt-0.5 shrink-0" />
              <span>
                {t("source", lang)}: {s.source_name}
                {s.last_verified && ` · ${t("verified", lang)} ${formatDate(s.last_verified, lang)}`}
                <span className="sr-only"> ({s.card_id})</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <AudioBar
        key={reply.answerId ?? a.title}
        req={reply.answerId ? { session_id: sessionId(), answer_id: reply.answerId } : null}
        lang={lang}
        autoPlay={reply.voice && props.latest}
        onEnded={props.onEnded}
      />
      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        {reply.answerId &&
          (rated ? (
            <span className="text-sm font-semibold text-brand">{t("thanks", lang)}</span>
          ) : (
            <>
              <span className="text-sm text-muted">{t("helpful", lang)}</span>
              <button type="button" onClick={() => rate("helpful")} className="flex h-10 w-10 items-center justify-center rounded-full bg-mint" aria-label="Yes">
                <Icon name="up" size={18} color="#1E7A3C" />
              </button>
              <button type="button" onClick={() => rate("not_helpful")} className="flex h-10 w-10 items-center justify-center rounded-full bg-soft" aria-label="No">
                <Icon name="down" size={18} color="#B42318" />
              </button>
            </>
          ))}
        <span className="flex-1" />
        <button type="button" onClick={share} className="flex min-h-10 items-center gap-1.5 rounded-full bg-[#1f9d55] px-3 text-sm font-bold text-white" aria-label={t("shareWa", lang)}>
          <Icon name="whatsapp" size={16} /> WhatsApp
        </button>
        <a href={telHref(helpline.number)} className="flex min-h-10 items-center gap-1.5 rounded-full bg-brand px-3 text-sm font-bold text-white">
          <Icon name="phone" size={16} /> {t("expert", lang)}
        </a>
      </div>
    </BotBubble>
  );
}

function SectionView({ s }: { s: Section }) {
  const heading = s.heading && <h3 className="text-lg font-bold">{s.heading}</h3>;
  if (s.style === "warning") {
    return (
      <section className="flex gap-3 rounded-2xl border border-gold-dark bg-warn-bg p-4 text-warn-ink">
        <Icon name="alert" size={22} className="mt-0.5 shrink-0" />
        <div className="flex flex-col gap-1">
          {heading}
          {s.items.map((x, i) => (
            <p key={i} className="text-base leading-relaxed">
              {x}
            </p>
          ))}
        </div>
      </section>
    );
  }
  if (s.style === "highlight") {
    return (
      <section className="flex flex-col gap-1 rounded-2xl bg-mint p-4">
        {heading}
        {s.items.map((x, i) => (
          <p key={i} className="text-lg font-semibold leading-relaxed text-brand-dark">
            {x}
          </p>
        ))}
      </section>
    );
  }
  if (s.style === "chips") {
    return (
      <section className="flex flex-col gap-2">
        {heading}
        <div className="flex flex-wrap gap-2">
          {s.items.map((x, i) => (
            <span key={i} className="rounded-full bg-mint px-3 py-1.5 text-base">
              {x}
            </span>
          ))}
        </div>
      </section>
    );
  }
  if (s.style === "steps") {
    return (
      <section className="flex flex-col gap-2">
        {heading}
        <ol className="flex flex-col gap-2.5">
          {s.items.map((x, i) => (
            <li key={i} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand text-sm font-bold text-white">{i + 1}</span>
              <span className="text-lg leading-relaxed">{x}</span>
            </li>
          ))}
        </ol>
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-1">
      {heading}
      {s.items.length === 1 ? (
        <p className="text-lg leading-relaxed">{s.items[0]}</p>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-lg leading-relaxed">
          {s.items.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Schemes({ lang, menu, busy, onPick }: { lang: Lang; menu: Menu | null; busy: boolean; onPick: (id: string, label: string) => void }) {
  const [tab, setTab] = useState<"all" | "central" | "state">("all");
  if (!menu) return <p className="animate-pulse text-muted">{t("loading", lang)}</p>;
  const list = menu.schemes.filter((s) => tab === "all" || (tab === "central" ? s.level === "central" : s.level !== "central"));
  return (
    <>
      <div className="grid grid-cols-3 gap-1 rounded-full bg-white p-1 shadow-sm" role="tablist">
        {(["all", "central", "state"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`min-h-11 rounded-full text-base font-semibold ${tab === k ? "bg-brand text-white" : "text-muted"}`}
          >
            {t(k, lang)}
          </button>
        ))}
      </div>
      <ul className="flex flex-col gap-2">
        {list.map((s) => (
          <li key={s.id}>
            <button
              type="button"
              disabled={busy}
              onClick={() => onPick(s.id, s.name)}
              className="flex w-full flex-col gap-1 rounded-2xl bg-white p-4 text-left shadow-sm disabled:opacity-60"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="text-lg font-bold leading-snug">{s.name}</span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    s.active ? "bg-mint text-brand-dark" : "bg-warn-bg text-warn-ink"
                  }`}
                >
                  {t(s.active ? "active" : "unclear", lang)}
                </span>
              </span>
              {lang !== "en" && <span className="text-[13px] text-muted">{s.name_en}</span>}
              {s.benefit && <span className="line-clamp-2 text-base text-ink">{s.benefit}</span>}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-center text-sm text-muted">{t("schemesNote", lang)}</p>
    </>
  );
}

function History({ lang, onOpen, onDeleted }: { lang: Lang; onOpen: (e: ReturnType<typeof loadHistory>[number]) => void; onDeleted: () => void }) {
  const [all, setAll] = useState(() => loadHistory());
  const [q, setQ] = useState("");
  const [note, setNote] = useState<"deleted" | "deleteFailed" | null>(null);
  const shown = searchHistory(all, q);

  async function forget() {
    if (!window.confirm(t("deleteConfirm", lang))) return;
    try {
      const res = await fetch("/api/forget", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId() }),
      });
      if (!res.ok) throw new Error(String(res.status));
      for (const k of LOCAL_KEYS) localStorage.removeItem(k);
      setAll([]);
      setNote("deleted");
      onDeleted();
    } catch {
      setNote("deleteFailed");
    }
  }

  return (
    <>
      {note && (
        <p className={`rounded-xl p-3 text-base font-semibold ${note === "deleted" ? "bg-mint text-brand-dark" : "bg-warn-bg text-warn-ink"}`} role="status">
          {t(note, lang)}
        </p>
      )}
      {all.length > 0 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchHistory", lang)}
          aria-label={t("searchHistory", lang)}
          className="min-h-12 rounded-full bg-white px-4 text-lg shadow-sm"
        />
      )}
      {all.length === 0 && !note && <p className="rounded-2xl bg-white p-4 text-lg shadow-sm">{t("noHistory", lang)}</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((e, i) => (
          <li key={`${e.at}-${i}`}>
            <button type="button" onClick={() => onOpen(e)} className="flex w-full items-center gap-3 rounded-2xl bg-white p-3.5 text-left shadow-sm">
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-muted">{formatDate(e.at, lang)}</span>
                <span className="block text-lg font-semibold">“{e.question}”</span>
                <span className="block truncate text-base text-muted">{e.answer.title}</span>
              </span>
              <Icon name="next" size={20} />
            </button>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">{t("historyNote", lang)}</p>
      <button type="button" onClick={() => void forget()} className="mt-auto flex min-h-12 items-center justify-center gap-2 rounded-full bg-white text-base font-semibold text-rec shadow-sm">
        <Icon name="trash" size={18} /> {t("deleteData", lang)}
      </button>
    </>
  );
}

function ComingSoon({ lang, helpline, what }: { lang: Lang; helpline: { name: string; number: string }; what: Soon }) {
  return (
    <>
      <div className="flex flex-col items-center gap-3 rounded-3xl bg-white p-6 text-center shadow-sm">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-mint">
          <Icon name={SOON_ICON[what]} size={32} color="#1E7A3C" />
        </span>
        <Bi k="soonTitle" lang={lang} big="text-2xl" className="items-center" />
        <p className="text-lg">{t("soonBody", lang)}</p>
      </div>
      <a href={telHref(helpline.number)} className="flex min-h-14 items-center justify-center gap-2 rounded-full bg-brand text-lg font-bold text-white shadow">
        <Icon name="phone" /> {helpline.name} · {helpline.number}
      </a>
    </>
  );
}

// ---------- small parts ----------

function Tile(props: { icon: IconName; k: TextKey; lang: Lang; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`flex min-h-[104px] flex-col items-center justify-center gap-2 rounded-2xl p-2.5 text-center shadow-sm ${props.primary ? "bg-brand text-white" : "bg-white"}`}
    >
      <span className={`flex h-11 w-11 items-center justify-center rounded-full ${props.primary ? "bg-white/20" : "bg-mint"}`}>
        <Icon name={props.icon} size={24} color={props.primary ? "#FFFFFF" : "#1E7A3C"} />
      </span>
      <span className="flex flex-col leading-tight">
        <span className="text-[15px] font-bold">{t(props.k, props.lang)}</span>
        {props.lang !== "en" && <span className={`text-[11px] ${props.primary ? "text-white/80" : "text-muted"}`}>({TEXT[props.k].en})</span>}
      </span>
    </button>
  );
}

function BigChoice(props: { icon: IconName; k: TextKey; lang: Lang; onClick: () => void }) {
  return (
    <button type="button" onClick={props.onClick} className="flex min-h-14 items-center gap-3 rounded-2xl bg-white px-4 text-left shadow-sm">
      <Icon name={props.icon} color="#1E7A3C" />
      <Bi k={props.k} lang={props.lang} />
    </button>
  );
}

function formatDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "kn" ? "kn-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" });
}
