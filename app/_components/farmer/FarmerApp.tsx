"use client";

import { useCallback, useEffect, useState } from "react";
import type { AskReply, PublicAnswer } from "@/lib/ladder/api";
import type { Menu } from "@/lib/ladder/menu";
import type { Choice, FollowUp, Section } from "@/lib/ladder/types";
import AudioBar from "./AudioBar";
import { addHistory, LOCAL_KEYS, loadHistory, searchHistory } from "./history";
import { prepareDocument } from "./photo";
import { playSpeech, sessionId, stopSpeech, unlockAudio } from "./speech";
import { Bi, Icon, Logo, t, telHref, TEXT, type Lang, type TextKey } from "./ui";
import VoiceAsk from "./VoiceAsk";

/**
 * The farmer's app (design: "Farmer Advisory App — UI/UX"): language + consent,
 * home tiles, crops, step-by-step questions, voice / typed questions, answers
 * with read-aloud, schemes. Every answer comes from /api/ask (published cards only).
 */

type Reply = { answer: PublicAnswer; answerId: string | null; voice: boolean; step: number; docText?: string };
type Screen =
  | { name: "home" }
  | { name: "crops" }
  | { name: "schemes" }
  | { name: "ask"; listen?: boolean; quiet?: boolean }
  | { name: "soon"; what: "prices" | "weather" }
  | { name: "history" }
  | { name: "reply"; reply: Reply };

const CONSENT_VERSION = "v1";
const CONTEXT_MINUTES = 30;
const KCC = { name: "Kisan Call Centre", number: "1800-180-1551" };

export default function FarmerApp() {
  const [ready, setReady] = useState(false);
  const [lang, setLang] = useState<Lang>("kn");
  const [consented, setConsented] = useState(false);
  const [stack, setStack] = useState<Screen[]>([{ name: "home" }]);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [docState, setDocState] = useState<null | "reading" | "docTooBig" | "docWrongType" | "docFailed">(null);
  const [last, setLast] = useState<Reply | null>(null);
  // What the last answer was about, so the next question can be a follow-up. Forgotten after 30 minutes or on Home.
  const [context, setContext] = useState<{ value: FollowUp; at: number } | null>(null);
  const followUp = context?.value ?? null;
  const fresh = (c: typeof context) => (c && Date.now() - c.at < CONTEXT_MINUTES * 60_000 ? c : null);
  const screen = stack[stack.length - 1];
  const helpline = menu?.helpline ?? KCC;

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

  const go = useCallback((next: Screen, replace = false) => {
    stopSpeech();
    setFailed(false);
    if (next.name === "ask") setContext((c) => (c && Date.now() - c.at < CONTEXT_MINUTES * 60_000 ? c : null));
    if (replace) setStack((s) => [...s.slice(0, -1), next]);
    else {
      window.history.pushState({ farmer: true }, "");
      setStack((s) => [...s, next]);
    }
    window.scrollTo(0, 0);
  }, []);

  const goHome = useCallback(() => {
    stopSpeech();
    setFailed(false);
    setContext(null);
    setStack([{ name: "home" }]);
  }, []);

  const back = () => window.history.back();

  async function ask(body: { text?: string; choice?: Choice; label?: string; voice?: boolean }, opts: { step?: number; replace?: boolean } = {}) {
    if (busy) return;
    // Runs inside the farmer's tap: lets the phone play the answer aloud later.
    unlockAudio();
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId(), language: lang, ...body, ...(body.text ? { previous: fresh(context)?.value ?? null } : {}) }),
      });
      const data = (await res.json()) as AskReply;
      if (!("answer" in data)) throw new Error(data.error);
      setContext(data.answer.context ? { value: data.answer.context, at: Date.now() } : null);
      const reply: Reply = { answer: data.answer, answerId: data.answer_id, voice: !!body.voice, step: opts.step ?? 1 };
      if (reply.answer.kind !== "question" && reply.answer.kind !== "choices") {
        addHistory({ at: new Date().toISOString(), question: body.text ?? body.label ?? data.answer.title, answer: data.answer, answerId: data.answer_id });
        setLast(reply);
        localStorage.setItem("fab_last", JSON.stringify({ ...reply, voice: false }));
      }
      go({ name: "reply", reply }, opts.replace);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  /** "Read a document": photo or PDF -> Sarvam Vision -> short explanation. */
  async function readDocument(file: File) {
    if (busy) return;
    unlockAudio();
    setFailed(false);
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
      setContext(data.answer.context ? { value: data.answer.context, at: Date.now() } : null);
      const reply: Reply = { answer: data.answer, answerId: data.answer_id, voice: false, step: 1, docText: data.document_text };
      addHistory({ at: new Date().toISOString(), question: `📄 ${t("docSent", lang)}`, answer: data.answer, answerId: data.answer_id });
      setLast(reply);
      go({ name: "reply", reply });
    } catch {
      setDocState("docFailed");
    } finally {
      setBusy(false);
    }
  }

  function chooseLang(l: Lang) {
    setLang(l);
    localStorage.setItem("fab_lang", l);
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

  const fallback = (
    <div className="grid gap-2">
      <BigChoice icon="leaf" k="cropProblem" lang={lang} onClick={() => go({ name: "crops" })} />
      <BigChoice icon="doc" k="schemes" lang={lang} onClick={() => go({ name: "schemes" })} />
      <a href={telHref(helpline.number)} className="flex min-h-14 items-center gap-3 rounded-xl bg-brand px-4 text-lg font-bold text-white">
        <Icon name="phone" /> {helpline.name} · {helpline.number}
      </a>
    </div>
  );

  let body: React.ReactNode;
  let title: React.ReactNode = null;
  switch (screen.name) {
    case "home":
      body = <Home lang={lang} onLang={chooseLang} languages={(menu?.languages ?? ["kn", "en"]) as Lang[]} go={go} last={last} />;
      break;
    case "crops":
      title = <Bi k="cropProblem" lang={lang} big="text-base" />;
      body = (
        <Crops
          lang={lang}
          menu={menu}
          busy={busy}
          onCrop={(id, label) => ask({ choice: { kind: "tree", tree_id: null, next: `set_crop:${id}` }, label })}
          onCard={(id, label) => ask({ choice: { kind: "card", card_type: "disease", card_id: id }, label })}
          onVoice={() => go({ name: "ask", listen: true })}
        />
      );
      break;
    case "schemes":
      title = <Bi k="schemes" lang={lang} big="text-base" />;
      body = <Schemes lang={lang} menu={menu} busy={busy} onPick={(id, label) => ask({ choice: { kind: "card", card_type: "scheme", card_id: id }, label })} />;
      break;
    case "ask":
      title = <Bi k="ask" lang={lang} big="text-base" />;
      body = (
        <>
          {followUp && (
            <div className="mb-3 flex items-start gap-2 rounded-xl bg-tint p-3 text-base">
              <span className="min-w-0 flex-1">
                <span className="font-semibold text-muted">{t("followingUp", lang)}:</span> “{followUp.question.split(" → ").pop()}”
              </span>
              <button type="button" onClick={() => setContext(null)} className="shrink-0 rounded-lg border border-line bg-white px-3 py-1 font-semibold">
                {t("newTopic", lang)}
              </button>
            </div>
          )}
          <VoiceAsk
            key={stack.length}
            lang={lang}
            busy={busy}
            autoStart={screen.listen}
            quietFail={screen.quiet}
            handsFree={handsFree}
            onHandsFree={(on) => {
              setHandsFree(on);
              localStorage.setItem("fab_handsfree", on ? "1" : "0");
            }}
            onAsk={(text, voice) => ask({ text, voice })}
            fallback={fallback}
          />
          <DocButton lang={lang} busy={busy} state={docState} onFile={(f) => void readDocument(f)} />
        </>
      );
      break;
    case "history":
      title = <Bi k="history" lang={lang} big="text-base" />;
      body = (
        <History
          lang={lang}
          onOpen={(e) => go({ name: "reply", reply: { answer: e.answer, answerId: e.answerId, voice: false, step: 1 } })}
          onDeleted={() => {
            setLast(null);
            setContext(null);
          }}
        />
      );
      break;
    case "soon":
      title = <Bi k={screen.what} lang={lang} big="text-base" />;
      body = <ComingSoon lang={lang} helpline={helpline} what={screen.what} />;
      break;
    case "reply": {
      const r = screen.reply;
      title = <Bi k={r.answer.kind === "question" ? "question" : "answer"} lang={lang} big="text-base" />;
      body =
        r.answer.kind === "question" ? (
          <Diagnose
            reply={r}
            lang={lang}
            busy={busy}
            onPick={(choice, label) => ask({ choice, label }, { step: r.step + 1 })}
            onRestart={() => go({ name: "crops" }, true)}
            onVoice={() => go({ name: "ask", listen: true })}
          />
        ) : r.answer.kind === "choices" ? (
          <Choices reply={r} busy={busy} onPick={(choice, label) => ask({ choice, label })} />
        ) : (
          <AnswerView
            reply={r}
            lang={lang}
            helpline={helpline}
            busy={busy}
            onPick={(choice, label) => ask({ choice, label })}
            onAskMore={() => go({ name: "ask" })}
            onSpeak={() => go({ name: "ask", listen: true })}
            onEnded={
              handsFree && r.voice ? () => go({ name: "ask", listen: true, quiet: true }) : undefined
            }
          />
        );
      break;
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-white">
      {screen.name !== "home" && (
        <header className="sticky top-0 z-10 flex min-h-14 items-center gap-2 border-b border-line bg-white px-3">
          <button type="button" onClick={back} className="flex h-11 w-11 items-center justify-center rounded-full" aria-label={t("back", lang)}>
            <Icon name="back" size={24} />
          </button>
          <div className="min-w-0 flex-1">{title}</div>
        </header>
      )}
      <main className="flex flex-1 flex-col gap-4 px-5 py-4">
        {failed && (
          <div className="rounded-2xl border border-gold-dark bg-warn-bg p-4 text-lg text-warn-ink" role="alert">
            {t("error", lang)}{" "}
            <a className="font-bold underline" href={telHref(helpline.number)}>
              {helpline.number}
            </a>
          </div>
        )}
        {busy && docState !== "reading" && (
          <p className="animate-pulse rounded-xl bg-tint p-3 text-center text-base font-semibold text-brand-dark" role="status">
            {t("thinking", lang)}
          </p>
        )}
        {body}
      </main>
      <nav className="sticky bottom-0 grid grid-cols-4 border-t border-line bg-white" aria-label="Main">
        <NavItem icon="home" k="home" lang={lang} active={screen.name === "home"} onClick={goHome} />
        <NavItem icon="mic" k="ask" lang={lang} active={screen.name === "ask"} onClick={() => go({ name: "ask" })} />
        <NavItem icon="list" k="history" lang={lang} active={screen.name === "history"} onClick={() => go({ name: "history" })} />
        <a href={telHref(helpline.number)} className="flex min-h-16 flex-col items-center justify-center gap-0.5 text-muted">
          <Icon name="phone" />
          <span className="text-xs font-semibold">{t("help", lang)}</span>
        </a>
      </nav>
    </div>
  );
}

// ---------- screens ----------

function Welcome(props: { lang: Lang; languages: Lang[]; onLang: (l: Lang) => void; onDone: () => void }) {
  const { lang } = props;
  const [agree, setAgree] = useState(false);
  const names: Record<Lang, string> = { kn: "ಕನ್ನಡ", en: "English" };
  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-white px-5 py-6">
      <div className="flex items-center gap-2.5">
        <Logo />
        <span className="text-base font-bold">{TEXT.app[lang]}</span>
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
            className={`flex min-h-16 items-center justify-center rounded-2xl border-2 text-xl font-bold ${
              lang === l ? "border-brand bg-tint text-brand-dark" : "border-line bg-white"
            }`}
          >
            {names[l]}
          </button>
        ))}
      </div>
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-soft p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">{t("consentTitle", lang)}</h2>
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              void playSpeech({ ui_key: "consent", language: lang }).catch(() => undefined);
            }}
            className="flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-white px-3 text-sm font-semibold"
          >
            <Icon name="speaker" size={18} color="#1B6B3A" /> {t("listen", lang)}
          </button>
        </div>
        <p className="text-base leading-relaxed">{t("consentBody", lang)}</p>
        <label className="flex min-h-12 items-center gap-3 text-lg font-semibold">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="h-6 w-6 accent-[#1B6B3A]" />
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
        className="min-h-14 rounded-xl bg-brand text-lg font-bold text-white disabled:opacity-40"
      >
        {t("continue", lang)}
      </button>
      <p className="text-center text-sm text-muted">{t("notGov", lang)}</p>
    </div>
  );
}

function Home(props: { lang: Lang; languages: Lang[]; onLang: (l: Lang) => void; go: (s: Screen) => void; last: Reply | null }) {
  const { lang, go } = props;
  const other = props.languages.find((l) => l !== lang);
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="text-base font-bold">{TEXT.app[lang]}</span>
        </div>
        {other && (
          <button
            type="button"
            onClick={() => props.onLang(other)}
            className="min-h-11 rounded-full border border-line px-3 text-sm font-semibold"
          >
            {other === "kn" ? "ಕನ್ನಡ" : "English"}
          </button>
        )}
      </div>
      <Bi k="howHelp" lang={lang} big="text-[26px]" />
      <div className="grid grid-cols-2 gap-3">
        <Tile icon="leaf" k="cropProblem" lang={lang} primary onClick={() => go({ name: "crops" })} />
        <Tile icon="doc" k="schemes" lang={lang} onClick={() => go({ name: "schemes" })} />
        <Tile icon="chart" k="prices" lang={lang} onClick={() => go({ name: "soon", what: "prices" })} />
        <Tile icon="cloud" k="weather" lang={lang} onClick={() => go({ name: "soon", what: "weather" })} />
      </div>
      <button
        type="button"
        onClick={() => go({ name: "ask", listen: true })}
        className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-soft p-4 text-left"
      >
        <Bi k="askVoice" lang={lang} />
        <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-gold-dark text-white shadow">
          <Icon name="mic" size={30} />
        </span>
      </button>
      {props.last && (
        <button
          type="button"
          onClick={() => go({ name: "reply", reply: props.last! })}
          className="flex min-h-12 items-center justify-between rounded-xl px-1 text-left text-base font-semibold text-brand"
        >
          <span>
            {t("recent", lang)}: {props.last.answer.title}
          </span>
          <Icon name="next" size={20} />
        </button>
      )}
      <p className="mt-auto text-center text-xs text-muted">{t("notGov", lang)}</p>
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
      <div className="grid grid-cols-2 gap-3">
        {menu.crops.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={props.busy}
            onClick={() => props.onCrop(c.id, c.name)}
            className="flex min-h-28 flex-col items-start justify-between rounded-2xl border border-line bg-soft p-3.5 text-left disabled:opacity-60"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-lg font-bold text-gold">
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
              className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-line bg-white px-4 py-2 text-left disabled:opacity-60"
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
      <button type="button" onClick={props.onVoice} className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-soft p-4 text-left">
        <Bi k="otherCrop" lang={lang} big="text-base" />
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gold-dark text-white">
          <Icon name="mic" size={24} />
        </span>
      </button>
    </>
  );
}

function Diagnose(props: {
  reply: Reply;
  lang: Lang;
  busy: boolean;
  onPick: (c: Choice, label: string) => void;
  onRestart: () => void;
  onVoice: () => void;
}) {
  const { reply, lang } = props;
  const a = reply.answer;
  const hasNotSure = a.buttons.some((b) => b.choice.kind === "tree" && b.choice.next === "escalate");
  const treeId = a.buttons.find((b) => b.choice.kind === "tree")?.choice;
  const buttons = [...a.buttons];
  if (!hasNotSure && treeId && treeId.kind === "tree") {
    buttons.push({ label: t("notSure", lang), choice: { kind: "tree", tree_id: treeId.tree_id, next: "escalate" } });
  }
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold text-muted">
          {t("question", lang)} {reply.step}
        </span>
        <span className="h-1.5 w-full overflow-hidden rounded-full bg-soft">
          <span className="block h-full rounded-full bg-brand" style={{ width: `${Math.min(100, reply.step * 30)}%` }} />
        </span>
      </div>
      <section className="flex flex-col gap-3 rounded-2xl border border-line bg-tint p-4">
        <h2 className="text-2xl font-bold leading-snug">{a.title}</h2>
        {reply.answerId && (
          <button
            type="button"
            onClick={() => {
              unlockAudio();
              void playSpeech({ session_id: sessionId(), answer_id: reply.answerId! }).catch(() => undefined);
            }}
            className="flex min-h-11 w-fit items-center gap-1.5 rounded-full border border-line bg-white px-3 text-sm font-semibold"
          >
            <Icon name="speaker" size={18} color="#1B6B3A" /> {t("hearQuestion", lang)}
          </button>
        )}
      </section>
      <div className="grid gap-3">
        {buttons.map((b, i) => (
          <button
            key={i}
            type="button"
            disabled={props.busy}
            onClick={() => props.onPick(b.choice, b.label)}
            className={`min-h-14 rounded-xl px-4 text-xl font-bold disabled:opacity-60 ${
              i === 0 ? "bg-brand text-white" : "border-2 border-brand bg-white text-brand-dark"
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <button type="button" onClick={props.onRestart} className="min-h-11 text-base font-semibold text-brand underline">
          {t("startAgain", lang)}
        </button>
        <button type="button" onClick={props.onVoice} className="flex min-h-11 items-center gap-1 text-base font-semibold text-brand">
          <Icon name="mic" size={18} /> {t("describeVoice", lang)}
        </button>
      </div>
    </>
  );
}

function Choices({ reply, busy, onPick }: { reply: Reply; busy: boolean; onPick: (c: Choice, label: string) => void }) {
  return (
    <>
      <h2 className="text-2xl font-bold leading-snug">{reply.answer.title}</h2>
      <div className="grid gap-2">
        {reply.answer.buttons.map((b, i) => (
          <button
            key={i}
            type="button"
            disabled={busy}
            onClick={() => onPick(b.choice, b.label)}
            className="flex min-h-14 items-center justify-between gap-2 rounded-xl border border-line bg-soft px-4 py-2 text-left text-lg font-semibold disabled:opacity-60"
          >
            {b.label}
            <Icon name="next" size={18} />
          </button>
        ))}
      </div>
    </>
  );
}

function AnswerView(props: {
  reply: Reply;
  lang: Lang;
  helpline: { name: string; number: string };
  busy: boolean;
  onPick: (c: Choice, label: string) => void;
  onAskMore: () => void;
  /** Stop the answer and speak straight away (interrupt). */
  onSpeak: () => void;
  onEnded?: () => void;
}) {
  const { reply, lang, helpline, onAskMore } = props;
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

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <AudioBar
            key={reply.answerId ?? a.title}
            req={reply.answerId ? { session_id: sessionId(), answer_id: reply.answerId } : null}
            lang={lang}
            autoPlay={reply.voice}
            onEnded={props.onEnded}
          />
        </div>
        <button
          type="button"
          onClick={() => {
            stopSpeech();
            props.onSpeak();
          }}
          className="flex h-[72px] w-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-gold-dark text-white"
          aria-label={t("speak", lang)}
        >
          <Icon name="mic" size={26} />
          <span className="text-[11px] font-semibold">{t("speak", lang)}</span>
        </button>
      </div>
      <h2 className={`text-2xl font-bold leading-snug ${a.escalated ? "text-warn-ink" : ""}`}>{a.title}</h2>
      {a.sections.map((s, i) => (
        <SectionView key={i} s={s} />
      ))}
      {reply.docText && (
        <details className="rounded-xl border border-line p-3">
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
              disabled={props.busy}
              onClick={() => props.onPick(b.choice, b.label)}
              className="flex min-h-12 items-center justify-between gap-2 rounded-xl border-2 border-brand bg-white px-4 py-2 text-left text-lg font-semibold text-brand-dark disabled:opacity-60"
            >
              {b.label}
              <Icon name="next" size={18} />
            </button>
          ))}
        </div>
      )}
      {a.sources.length > 0 && (
        <ul className="flex flex-col gap-1 border-t border-line pt-3 text-sm text-muted">
          {a.sources.map((s, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <Icon name="check" size={16} color="#1B6B3A" className="mt-0.5 shrink-0" />
              <span>
                {t("source", lang)}: {s.source_name}
                {s.last_verified && ` · ${t("verified", lang)} ${formatDate(s.last_verified, lang)}`}
                <span className="sr-only"> ({s.card_id})</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      {reply.answerId && (
        <div className="flex items-center gap-3 text-base">
          {rated ? (
            <span className="font-semibold text-brand">{t("thanks", lang)}</span>
          ) : (
            <>
              <span>{t("helpful", lang)}</span>
              <button type="button" onClick={() => rate("helpful")} className="flex h-11 w-11 items-center justify-center rounded-full border border-line" aria-label="Yes">
                <Icon name="up" size={20} color="#1B6B3A" />
              </button>
              <button type="button" onClick={() => rate("not_helpful")} className="flex h-11 w-11 items-center justify-center rounded-full border border-line" aria-label="No">
                <Icon name="down" size={20} color="#B42318" />
              </button>
            </>
          )}
        </div>
      )}
      <div className="mt-auto grid grid-cols-2 gap-3 pt-2">
        <button type="button" onClick={onAskMore} className="min-h-14 rounded-xl border-2 border-brand bg-white text-lg font-bold text-brand-dark">
          {t("askMore", lang)}
        </button>
        <a href={telHref(helpline.number)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-bold text-white">
          <Icon name="phone" size={20} /> {t("expert", lang)}
        </a>
      </div>
    </>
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
      <section className="flex flex-col gap-1 rounded-2xl bg-tint p-4">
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
            <span key={i} className="rounded-full border border-line bg-soft px-3 py-1.5 text-base">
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
      <div className="grid grid-cols-3 gap-1 rounded-xl bg-soft p-1" role="tablist">
        {(["all", "central", "state"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`min-h-11 rounded-lg text-base font-semibold ${tab === k ? "bg-white text-brand-dark shadow" : "text-muted"}`}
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
              className="flex w-full flex-col gap-1 rounded-2xl border border-line bg-white p-4 text-left disabled:opacity-60"
            >
              <span className="flex items-start justify-between gap-2">
                <span className="text-lg font-bold leading-snug">{s.name}</span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    s.active ? "bg-tint text-brand-dark" : "bg-warn-bg text-warn-ink"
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

function DocButton({ lang, busy, state, onFile }: { lang: Lang; busy: boolean; state: string | null; onFile: (f: File) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {state === "reading" && (
        <p className="animate-pulse rounded-xl bg-tint p-3 text-center text-base font-semibold text-brand-dark" role="status">
          {t("readingDoc", lang)}
        </p>
      )}
      {state && state !== "reading" && (
        <p className="rounded-xl bg-warn-bg p-3 text-base text-warn-ink" role="alert">
          {t(state as "docTooBig" | "docWrongType" | "docFailed", lang)}
        </p>
      )}
      <label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border border-line bg-soft px-4 py-2 ${busy ? "pointer-events-none opacity-50" : ""}`}>
        <Icon name="doc" color="#1B6B3A" />
        <span className="flex flex-col">
          <span className="text-lg font-bold">{t("readDoc", lang)}</span>
          <span className="text-sm text-muted">{t("readDocHint", lang)}</span>
        </span>
        <input
          type="file"
          accept="image/*,application/pdf"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) onFile(f);
          }}
        />
      </label>
    </div>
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
        <p className={`rounded-xl p-3 text-base font-semibold ${note === "deleted" ? "bg-tint text-brand-dark" : "bg-warn-bg text-warn-ink"}`} role="status">
          {t(note, lang)}
        </p>
      )}
      {all.length > 0 && (
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t("searchHistory", lang)}
          aria-label={t("searchHistory", lang)}
          className="min-h-12 rounded-xl border border-line px-3 text-lg"
        />
      )}
      {all.length === 0 && !note && <p className="rounded-xl bg-soft p-4 text-lg">{t("noHistory", lang)}</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((e, i) => (
          <li key={`${e.at}-${i}`}>
            <button type="button" onClick={() => onOpen(e)} className="flex w-full items-center gap-3 rounded-xl border border-line p-3 text-left">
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
      <button type="button" onClick={() => void forget()} className="mt-auto flex min-h-12 items-center justify-center gap-2 rounded-xl border border-line text-base font-semibold text-rec">
        <Icon name="trash" size={18} /> {t("deleteData", lang)}
      </button>
    </>
  );
}

function ComingSoon({ lang, helpline, what }: { lang: Lang; helpline: { name: string; number: string }; what: "prices" | "weather" }) {
  return (
    <>
      <div className="flex flex-col items-center gap-3 rounded-2xl bg-soft p-6 text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white">
          <Icon name={what === "prices" ? "chart" : "cloud"} size={32} color="#1B6B3A" />
        </span>
        <Bi k="soonTitle" lang={lang} big="text-2xl" className="items-center" />
        <p className="text-lg">{t("soonBody", lang)}</p>
      </div>
      <a href={telHref(helpline.number)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-bold text-white">
        <Icon name="phone" /> {helpline.name} · {helpline.number}
      </a>
    </>
  );
}

// ---------- small parts ----------

function Tile(props: { icon: Parameters<typeof Icon>[0]["name"]; k: TextKey; lang: Lang; primary?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`flex min-h-[120px] flex-col items-start justify-between rounded-2xl p-3.5 text-left ${
        props.primary ? "bg-tint" : "border border-line bg-soft"
      }`}
    >
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${props.primary ? "bg-brand" : "border border-line bg-white"}`}>
        <Icon name={props.icon} size={24} color={props.primary ? "#F2C14E" : "#1B6B3A"} />
      </span>
      <Bi k={props.k} lang={props.lang} />
    </button>
  );
}

function BigChoice(props: { icon: Parameters<typeof Icon>[0]["name"]; k: TextKey; lang: Lang; onClick: () => void }) {
  return (
    <button type="button" onClick={props.onClick} className="flex min-h-14 items-center gap-3 rounded-xl border-2 border-brand bg-white px-4 text-left">
      <Icon name={props.icon} color="#1B6B3A" />
      <Bi k={props.k} lang={props.lang} />
    </button>
  );
}

function NavItem(props: { icon: Parameters<typeof Icon>[0]["name"]; k: TextKey; lang: Lang; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      aria-current={props.active ? "page" : undefined}
      className={`flex min-h-16 flex-col items-center justify-center gap-0.5 ${props.active ? "text-brand" : "text-muted"}`}
    >
      <Icon name={props.icon} />
      <span className="text-xs font-semibold">{t(props.k, props.lang)}</span>
    </button>
  );
}

function formatDate(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(lang === "kn" ? "kn-IN" : "en-IN", { day: "numeric", month: "short", year: "numeric" });
}
