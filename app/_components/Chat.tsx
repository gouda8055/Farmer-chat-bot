"use client";

import { useEffect, useRef, useState } from "react";
import type { AskReply, PublicAnswer } from "@/lib/ladder/api";
import type { Choice } from "@/lib/ladder/types";

type Lang = "kn" | "en";

const UI: Record<string, Record<Lang, string>> = {
  app: { kn: "ರೈತ ಸಲಹೆ", en: "Farmer Advice" },
  notGov: {
    kn: "ಇದು ಸರ್ಕಾರಿ ಸೇವೆ ಅಲ್ಲ. ತುರ್ತು ಸಹಾಯಕ್ಕೆ ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್ 1800-180-1551 (ಉಚಿತ).",
    en: "This is not a government service. For urgent help call Kisan Call Centre 1800-180-1551 (free).",
  },
  hello: {
    kn: "ನಮಸ್ಕಾರ! ಬೆಳೆ ರೋಗ, ಕೀಟ ಅಥವಾ ಸರ್ಕಾರಿ ಯೋಜನೆಗಳ ಬಗ್ಗೆ ಕೇಳಿ.",
    en: "Hello! Ask about crop diseases, pests or government schemes.",
  },
  placeholder: { kn: "ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ…", en: "Type your question…" },
  send: { kn: "ಕಳುಹಿಸಿ", en: "Send" },
  you: { kn: "ನೀವು", en: "You" },
  thinking: { kn: "ಉತ್ತರ ಹುಡುಕುತ್ತಿದೆ…", en: "Finding the answer…" },
  crop: { kn: "🌾 ಬೆಳೆ ಸಮಸ್ಯೆ", en: "🌾 Crop problem" },
  schemes: { kn: "📜 ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು", en: "📜 Government schemes" },
  helpline: { kn: "☎️ ಸಹಾಯವಾಣಿ", en: "☎️ Helpline" },
  source: { kn: "ಮೂಲ", en: "Source" },
  checked: { kn: "ಪರಿಶೀಲಿಸಿದ ದಿನಾಂಕ", en: "checked on" },
  helpful: { kn: "ಉಪಯುಕ್ತವೇ?", en: "Was this helpful?" },
  thanks: { kn: "ಧನ್ಯವಾದ!", en: "Thank you!" },
  error: {
    kn: "ಕ್ಷಮಿಸಿ, ಈಗ ಉತ್ತರ ನೀಡಲು ಆಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್ 1800-180-1551 ಗೆ ಕರೆ ಮಾಡಿ.",
    en: "Sorry, I cannot answer right now. Please call the Kisan Call Centre on 1800-180-1551.",
  },
  helplineQ: { kn: "ಸಹಾಯವಾಣಿ", en: "helpline number" },
};

type Entry =
  | { kind: "farmer"; text: string }
  | { kind: "bot"; answer: PublicAnswer; answerId: string | null; rated?: boolean }
  | { kind: "error" };

function sessionId(): string {
  let id = localStorage.getItem("fab_session");
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem("fab_session", id);
  }
  return id;
}

export default function Chat() {
  const [lang, setLang] = useState<Lang>("kn");
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const t = (k: keyof typeof UI) => UI[k][lang];

  useEffect(() => {
    const saved = localStorage.getItem("fab_lang");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved choice once, after the page loads
    if (saved === "en" || saved === "kn") setLang(saved);
  }, []);
  useEffect(() => bottom.current?.scrollIntoView({ behavior: "smooth" }), [entries, busy]);

  function switchLang(l: Lang) {
    setLang(l);
    localStorage.setItem("fab_lang", l);
  }

  async function ask(body: { text?: string; choice?: Choice; label?: string }, shown: string) {
    if (busy) return;
    setEntries((e) => [...e, { kind: "farmer", text: shown }]);
    setBusy(true);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ session_id: sessionId(), language: lang, ...body }),
      });
      const reply = (await res.json()) as AskReply;
      if ("answer" in reply) setEntries((e) => [...e, { kind: "bot", answer: reply.answer, answerId: reply.answer_id }]);
      else setEntries((e) => [...e, { kind: "error" }]);
    } catch {
      setEntries((e) => [...e, { kind: "error" }]);
    } finally {
      setBusy(false);
    }
  }

  function send() {
    const q = text.trim();
    if (!q) return;
    setText("");
    void ask({ text: q }, q);
  }

  async function rate(i: number, answerId: string, rating: "helpful" | "not_helpful") {
    setEntries((e) => e.map((x, j) => (j === i && x.kind === "bot" ? { ...x, rated: true } : x)));
    await fetch("/api/feedback", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ session_id: sessionId(), answer_id: answerId, rating }),
    }).catch(() => undefined);
  }

  const quick = (
    <div className="grid gap-2">
      <BigButton onClick={() => ask({ choice: { kind: "tree", tree_id: null, next: "show_crop_list" }, label: t("crop") }, t("crop"))}>
        {t("crop")}
      </BigButton>
      <BigButton onClick={() => ask({ choice: { kind: "tree", tree_id: null, next: "show_scheme_list" }, label: t("schemes") }, t("schemes"))}>
        {t("schemes")}
      </BigButton>
      <BigButton onClick={() => ask({ text: t("helplineQ") }, t("helpline"))}>{t("helpline")}</BigButton>
    </div>
  );

  const last = entries.at(-1);
  const showQuick = !busy && (entries.length === 0 || last?.kind === "error" || (last?.kind === "bot" && last.answer.escalated));

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col bg-stone-50">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-green-800 px-4 py-3 text-white">
        <h1 className="text-xl font-bold">{t("app")}</h1>
        <div className="flex overflow-hidden rounded-full border border-white/60 text-base" role="group" aria-label="Language">
          {(["kn", "en"] as const).map((l) => (
            <button
              key={l}
              onClick={() => switchLang(l)}
              className={`px-3 py-1 ${lang === l ? "bg-white font-bold text-green-900" : "text-white"}`}
              aria-pressed={lang === l}
            >
              {l === "kn" ? "ಕನ್ನಡ" : "English"}
            </button>
          ))}
        </div>
      </header>

      <main className="flex flex-1 flex-col gap-3 p-3">
        <p className="rounded-xl bg-white p-4 text-lg shadow-sm">{t("hello")}</p>

        {entries.map((e, i) => {
          if (e.kind === "farmer") {
            return (
              <div key={i} className="self-end max-w-[85%] rounded-2xl rounded-br-sm bg-green-700 px-4 py-2 text-lg text-white">
                <span className="sr-only">{t("you")}: </span>
                {e.text}
              </div>
            );
          }
          if (e.kind === "error") {
            return (
              <p key={i} className="rounded-xl border border-red-300 bg-red-50 p-4 text-lg text-red-900">
                {t("error")}
              </p>
            );
          }
          const a = e.answer;
          return (
            <article key={i} className={`rounded-2xl bg-white p-4 shadow-sm ${a.escalated ? "border-2 border-amber-400" : ""}`}>
              <h2 className="text-xl font-bold text-green-900">{a.title}</h2>
              {a.sections.map((s, j) => (
                <section key={j} className="mt-3">
                  {s.heading && <h3 className="font-semibold text-stone-800">{s.heading}</h3>}
                  {s.items.length === 1 && !s.heading ? (
                    <p className="text-lg leading-relaxed">{s.items[0]}</p>
                  ) : (
                    <ul className="list-disc space-y-1 pl-5 text-lg leading-relaxed">
                      {s.items.map((item, k) => (
                        <li key={k}>{item}</li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
              {a.buttons.length > 0 && (
                <div className="mt-4 grid gap-2">
                  {a.buttons.map((b, j) => (
                    <BigButton key={j} disabled={busy} onClick={() => ask({ choice: b.choice, label: b.label }, b.label)}>
                      {b.label}
                    </BigButton>
                  ))}
                </div>
              )}
              {a.sources.length > 0 && (
                <ul className="mt-4 space-y-1 border-t border-stone-200 pt-2 text-sm text-stone-600">
                  {a.sources.map((s, j) => (
                    <li key={j}>
                      {t("source")}: {s.source_name} ({s.card_id}) · {t("checked")} {s.last_verified ?? "—"}
                    </li>
                  ))}
                </ul>
              )}
              {e.answerId && (
                <div className="mt-3 flex items-center gap-3 text-base text-stone-700">
                  {e.rated ? (
                    <span>{t("thanks")}</span>
                  ) : (
                    <>
                      <span>{t("helpful")}</span>
                      <button className="rounded-full border px-3 py-1 text-xl" aria-label="Yes" onClick={() => rate(i, e.answerId!, "helpful")}>
                        👍
                      </button>
                      <button className="rounded-full border px-3 py-1 text-xl" aria-label="No" onClick={() => rate(i, e.answerId!, "not_helpful")}>
                        👎
                      </button>
                    </>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {busy && <p className="animate-pulse text-lg text-stone-600">{t("thinking")}</p>}
        {showQuick && quick}
        <div ref={bottom} />
      </main>

      <footer className="sticky bottom-0 border-t border-stone-200 bg-white p-3">
        <form
          className="flex gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            send();
          }}
        >
          <input
            value={text}
            onChange={(ev) => setText(ev.target.value)}
            maxLength={500}
            placeholder={t("placeholder")}
            className="min-w-0 flex-1 rounded-xl border border-stone-300 px-3 py-3 text-lg"
            aria-label={t("placeholder")}
          />
          <button disabled={busy || !text.trim()} className="rounded-xl bg-green-700 px-4 py-3 text-lg font-bold text-white disabled:opacity-50">
            {t("send")}
          </button>
        </form>
        <p className="mt-2 text-center text-xs text-stone-500">{t("notGov")}</p>
      </footer>
    </div>
  );
}

function BigButton(props: { onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      className="w-full rounded-xl border-2 border-green-700 bg-white px-4 py-3 text-left text-lg font-semibold text-green-900 active:bg-green-50 disabled:opacity-50"
    >
      {props.children}
    </button>
  );
}
