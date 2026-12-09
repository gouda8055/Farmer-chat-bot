"use client";

import { useEffect, useState } from "react";
import { normaliseTicket, type ComplaintCategory, type ComplaintStatus } from "@/lib/complaints/ticket";
import { sessionId } from "./speech";
import { Bi, Icon, t, telHref, type Lang, type TextKey } from "./ui";
import VoiceAsk from "./VoiceAsk";

/**
 * "Register problem" and "Complaint status" screens. The farmer gives no name
 * or phone number; they keep the ticket number (also saved on this phone).
 */

type Saved = { ticket: string; at: string };
const TICKETS_KEY = "fab_tickets";

export function savedTickets(): Saved[] {
  try {
    const raw = localStorage.getItem(TICKETS_KEY);
    const list = raw ? (JSON.parse(raw) as Saved[]) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x?.ticket === "string").slice(0, 20) : [];
  } catch {
    return [];
  }
}

function saveTicket(ticket: string) {
  const list = [{ ticket, at: new Date().toISOString() }, ...savedTickets().filter((x) => x.ticket !== ticket)].slice(0, 20);
  localStorage.setItem(TICKETS_KEY, JSON.stringify(list));
}

const CATEGORIES: { id: ComplaintCategory; k: TextKey; icon: Parameters<typeof Icon>[0]["name"] }[] = [
  { id: "crop", k: "cropProblem", icon: "leaf" },
  { id: "scheme", k: "schemes", icon: "bank" },
  { id: "market", k: "prices", icon: "chart" },
  { id: "weather", k: "catWeather", icon: "cloud" },
  { id: "other", k: "catOther", icon: "doc" },
];

export function ComplaintForm(props: { lang: Lang; helpline: { number: string }; onStatus: (ticket: string) => void }) {
  const { lang } = props;
  const [category, setCategory] = useState<ComplaintCategory | null>(null);
  const [text, setText] = useState("");
  const [voice, setVoice] = useState(false);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<null | "tooShort" | "complaintFailed">(null);
  const [ticket, setTicket] = useState<string | null>(null);

  async function submit() {
    if (!category || sending) return;
    if (text.trim().length < 3) return setProblem("tooShort");
    setSending(true);
    setProblem(null);
    try {
      const res = await fetch("/api/complaint", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId(), category, description: text.trim(), language: lang, voice }),
      });
      const data = (await res.json()) as { ticket?: string };
      if (!res.ok || !data.ticket) throw new Error(String(res.status));
      saveTicket(data.ticket);
      setTicket(data.ticket);
    } catch {
      setProblem("complaintFailed");
    } finally {
      setSending(false);
    }
  }

  if (ticket) return <TicketDone lang={lang} ticket={ticket} onStatus={() => props.onStatus(ticket)} />;

  return (
    <>
      <p className="rounded-2xl bg-white p-4 text-base shadow-sm">{t("complaintIntro", lang)}</p>
      <section className="flex flex-col gap-2">
        <Bi k="pickCategory" lang={lang} big="text-xl" />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3" role="radiogroup">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={category === c.id}
              onClick={() => setCategory(c.id)}
              className={`flex min-h-14 items-center gap-2 rounded-2xl px-3 text-left text-base font-bold shadow-sm ${
                category === c.id ? "bg-brand text-white" : "bg-white text-ink"
              }`}
            >
              <Icon name={c.icon} size={20} color={category === c.id ? "#FFFFFF" : "#1E7A3C"} />
              {t(c.k, lang)}
            </button>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <Bi k="describeProblem" lang={lang} big="text-xl" />
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={1000}
          rows={5}
          placeholder={t("complaintPlaceholder", lang)}
          aria-label={t("describeProblem", lang)}
          className="w-full rounded-2xl bg-white p-3 text-lg shadow-sm outline-none focus:ring-2 focus:ring-brand"
        />
        <p className="text-sm text-muted">{t("noPersonal", lang)}</p>
        <VoiceAsk
          lang={lang}
          busy={sending}
          placeholder="describeProblem"
          handsFree={false}
          micOnly
          onAsk={(heard) => {
            setVoice(true);
            setText((old) => (old.trim() ? `${old.trim()} ${heard}` : heard).slice(0, 1000));
          }}
        />
      </section>
      {problem && (
        <p className="rounded-2xl bg-warn-bg p-3.5 text-base text-warn-ink" role="alert">
          {t(problem, lang)}{" "}
          {problem === "complaintFailed" && (
            <a className="font-bold underline" href={telHref(props.helpline.number)}>
              {props.helpline.number}
            </a>
          )}
        </p>
      )}
      <button
        type="button"
        disabled={!category || !text.trim() || sending}
        onClick={() => void submit()}
        className="flex min-h-14 items-center justify-center gap-2 rounded-full bg-brand text-lg font-bold text-white shadow disabled:opacity-40"
      >
        {sending ? t("sending", lang) : t("submitComplaint", lang)} <Icon name="next" size={20} />
      </button>
    </>
  );
}

function TicketDone({ lang, ticket, onStatus }: { lang: Lang; ticket: string; onStatus: () => void }) {
  const [copied, setCopied] = useState(false);
  function share() {
    const text = `${t("shareTicket", lang)} ${ticket}\n${window.location.origin}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }
  return (
    <div className="flex flex-col items-center gap-4 rounded-3xl bg-white p-6 text-center shadow-sm">
      <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[#2fa84f] text-white shadow">
        <Icon name="check" size={36} />
      </span>
      <h2 className="text-2xl font-extrabold text-brand-dark">{t("complaintDone", lang)}</h2>
      <div className="flex w-full flex-col items-center gap-1 rounded-2xl bg-mint p-4">
        <span className="text-base font-semibold text-muted">{t("ticketLabel", lang)}</span>
        <span className="font-mono text-3xl font-extrabold tracking-wide text-ink">{ticket}</span>
        <span className="text-base">{t("keepTicket", lang)}</span>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(ticket).then(() => setCopied(true), () => undefined);
          }}
          className="flex min-h-12 items-center gap-2 rounded-full border-2 border-brand px-5 text-base font-bold text-brand-dark"
        >
          <Icon name="doc" size={18} /> {copied ? t("copied", lang) : t("copy", lang)}
        </button>
        <button type="button" onClick={share} className="flex min-h-12 items-center gap-2 rounded-full bg-[#1f9d55] px-5 text-base font-bold text-white">
          <Icon name="whatsapp" size={18} /> {t("shareWa", lang)}
        </button>
      </div>
      <button type="button" onClick={onStatus} className="flex min-h-12 items-center gap-2 rounded-full bg-brand px-6 text-base font-bold text-white">
        {t("checkStatus", lang)} <Icon name="next" size={18} />
      </button>
    </div>
  );
}

type View = {
  ticket: string;
  status: ComplaintStatus;
  created_at: string;
  reply: string | null;
  events: { status: ComplaintStatus; at: string }[];
};

const STEP_TEXT: Record<ComplaintStatus, TextKey> = {
  received: "stReceived",
  in_review: "stInReview",
  resolved: "stResolved",
  closed: "stClosed",
};
const ORDER: ComplaintStatus[] = ["received", "in_review", "resolved"];

export function ComplaintStatusView({ lang, initial }: { lang: Lang; initial?: string }) {
  const [input, setInput] = useState(initial ?? "");
  const [view, setView] = useState<View | null>(null);
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState<null | "badTicket" | "ticketNotFound" | "statusFailed">(null);
  const [mine] = useState(() => savedTickets());

  async function look(raw: string) {
    const ticket = normaliseTicket(raw);
    setView(null);
    if (!ticket) return setProblem("badTicket");
    setInput(ticket);
    setProblem(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/complaint?ticket=${encodeURIComponent(ticket)}`);
      if (res.status === 404) return setProblem("ticketNotFound");
      if (!res.ok) throw new Error(String(res.status));
      setView((await res.json()) as View);
    } catch {
      setProblem("statusFailed");
    } finally {
      setLoading(false);
    }
  }

  // Opened straight from "Check status" after registering: look it up at once.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one lookup when the screen opens with a number
    if (initial) void look(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);

  return (
    <>
      <form
        className="flex flex-col gap-2 rounded-2xl bg-white p-4 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void look(input);
        }}
      >
        <label htmlFor="ticket" className="text-base font-semibold text-muted">
          {t("enterTicket", lang)}
        </label>
        <div className="flex items-center gap-2 rounded-full border border-line bg-white p-1.5">
          <input
            id="ticket"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="RM-2026-123456"
            inputMode="text"
            autoCapitalize="characters"
            className="min-h-11 min-w-0 flex-1 bg-transparent pl-3 font-mono text-lg outline-none"
          />
          <button type="submit" disabled={loading || !input.trim()} className="flex h-11 w-11 items-center justify-center rounded-full bg-brand text-white disabled:opacity-50" aria-label={t("checkStatus", lang)}>
            <SearchIcon />
          </button>
        </div>
      </form>

      {mine.length > 0 && !view && (
        <section className="flex flex-col gap-2">
          <Bi k="myTickets" lang={lang} big="text-base" />
          <div className="flex flex-wrap gap-2">
            {mine.map((m) => (
              <button key={m.ticket} type="button" onClick={() => void look(m.ticket)} className="min-h-11 rounded-full bg-white px-4 font-mono text-base font-semibold shadow-sm">
                {m.ticket}
              </button>
            ))}
          </div>
        </section>
      )}

      {loading && <p className="animate-pulse rounded-2xl bg-white p-4 text-center text-muted">{t("loading", lang)}</p>}
      {problem && (
        <p className="rounded-2xl bg-warn-bg p-3.5 text-base text-warn-ink" role="alert">
          {t(problem, lang)}
        </p>
      )}

      {view && <Timeline lang={lang} view={view} />}
    </>
  );
}

function Timeline({ lang, view }: { lang: Lang; view: View }) {
  const steps: ComplaintStatus[] = view.status === "closed" ? [...ORDER.filter((s) => view.events.some((e) => e.status === s)), "closed"] : ORDER;
  const reached = (s: ComplaintStatus) =>
    view.events.some((e) => e.status === s) || (view.status !== "closed" && ORDER.indexOf(view.status) >= ORDER.indexOf(s));
  const when = (s: ComplaintStatus) => {
    const e = [...view.events].reverse().find((x) => x.status === s);
    return e ? formatTime(e.at, lang) : null;
  };
  return (
    <section className="flex flex-col gap-4 rounded-3xl bg-white p-5 shadow-sm">
      <div className="flex flex-col">
        <span className="text-sm font-semibold text-muted">{t("ticketLabel", lang)}</span>
        <span className="font-mono text-2xl font-extrabold">{view.ticket}</span>
      </div>
      <ol className="flex flex-col">
        {steps.map((s, i) => {
          const done = reached(s);
          const at = when(s);
          return (
            <li key={s} className="relative flex gap-3 pb-5 last:pb-0">
              {i < steps.length - 1 && <span className={`absolute left-[13px] top-7 h-[calc(100%-1.5rem)] w-0.5 ${reached(steps[i + 1]) ? "bg-[#2fa84f]" : "bg-line"}`} aria-hidden="true" />}
              <span className={`relative z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${done ? "bg-[#2fa84f] text-white" : "border-2 border-line bg-white"}`}>
                {done && <Icon name="check" size={16} />}
              </span>
              <span className="flex flex-col">
                <span className={`text-lg font-bold ${done ? "text-ink" : "text-muted"}`}>{t(STEP_TEXT[s], lang)}</span>
                {done && at && <span className="text-sm text-muted">{at}</span>}
              </span>
            </li>
          );
        })}
      </ol>
      {view.reply && (
        <div className="rounded-2xl bg-mint p-4">
          <span className="text-sm font-semibold text-brand-dark">{t("teamReply", lang)}</span>
          <p className="mt-1 whitespace-pre-line text-lg">{view.reply}</p>
        </div>
      )}
    </section>
  );
}

function SearchIcon() {
  return (
    <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-4-4" />
    </svg>
  );
}

function formatTime(iso: string, lang: Lang): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === "kn" ? "kn-IN" : "en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
}
