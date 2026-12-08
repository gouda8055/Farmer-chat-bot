"use client";

/** Shared pieces for the farmer screens: words in both languages, icons, buttons. */
import type { ReactNode } from "react";

export type Lang = "kn" | "en";

export const TEXT = {
  app: { kn: "ರೈತ ಸಲಹೆ", en: "Farmer Advice" },
  chooseLang: { kn: "ನಿಮ್ಮ ಭಾಷೆ ಆಯ್ಕೆಮಾಡಿ", en: "Choose your language" },
  consentTitle: { kn: "ನಿಮ್ಮ ಧ್ವನಿ ಮತ್ತು ಮಾಹಿತಿ", en: "Your voice and data" },
  consentBody: {
    kn: "ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಮಾತ್ರ ನಿಮ್ಮ ಧ್ವನಿಯನ್ನು ಬಳಸುತ್ತೇವೆ. ಧ್ವನಿಮುದ್ರಣವನ್ನು ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ. ಸಲಹೆಯನ್ನು ಉತ್ತಮಗೊಳಿಸಲು ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಮತ್ತು ಉತ್ತರಗಳನ್ನು ನಿಮ್ಮ ಹೆಸರು ಅಥವಾ ಫೋನ್ ಸಂಖ್ಯೆ ಇಲ್ಲದೆ ಉಳಿಸಲಾಗುತ್ತದೆ.",
    en: "We use your voice only to understand your question. The recording is not kept. Your questions and answers are saved without your name or phone number, to improve the advice.",
  },
  listen: { kn: "ಕೇಳಿ", en: "Listen" },
  agree: { kn: "ನಾನು ಒಪ್ಪುತ್ತೇನೆ", en: "I agree" },
  continue: { kn: "ಮುಂದುವರಿಸಿ", en: "Continue" },
  notGov: {
    kn: "ಇದು ಸರ್ಕಾರಿ ಸೇವೆ ಅಲ್ಲ. ಸಲಹೆ ಮಾತ್ರ.",
    en: "This is not a government service. Advice only.",
  },
  howHelp: { kn: "ಏನು ಸಹಾಯ ಬೇಕು?", en: "How can we help you today?" },
  cropProblem: { kn: "ಬೆಳೆ ಸಮಸ್ಯೆ", en: "Crop problem" },
  schemes: { kn: "ಯೋಜನೆಗಳು", en: "Schemes" },
  prices: { kn: "ಮಾರುಕಟ್ಟೆ ಬೆಲೆ", en: "Mandi prices" },
  weather: { kn: "ಹವಾಮಾನ", en: "Weather" },
  askVoice: { kn: "ಅಥವಾ ಮಾತನಾಡಿ ಕೇಳಿ", en: "Or just ask by voice" },
  recent: { kn: "ಹಿಂದಿನ ಉತ್ತರ", en: "Recent answer" },
  home: { kn: "ಮುಖಪುಟ", en: "Home" },
  ask: { kn: "ಕೇಳಿ", en: "Ask" },
  help: { kn: "ಸಹಾಯ", en: "Help" },
  back: { kn: "ಹಿಂದೆ", en: "Back" },
  tapCrop: { kn: "ಯಾವ ಬೆಳೆ?", en: "Tap your crop" },
  anyCrop: { kn: "ಯಾವುದೇ ಬೆಳೆಯಲ್ಲಿ", en: "In any crop" },
  otherCrop: { kn: "ಬೇರೆ ಬೆಳೆ? ಹೆಸರು ಹೇಳಿ", en: "Other crop? Say its name" },
  question: { kn: "ಪ್ರಶ್ನೆ", en: "Question" },
  hearQuestion: { kn: "ಪ್ರಶ್ನೆ ಕೇಳಿ", en: "Hear question" },
  notSure: { kn: "ಗೊತ್ತಿಲ್ಲ", en: "Not sure" },
  startAgain: { kn: "ಮತ್ತೆ ಆರಂಭಿಸಿ", en: "Start again" },
  describeVoice: { kn: "ಮಾತನಾಡಿ ವಿವರಿಸಿ", en: "Describe by voice" },
  tapMic: { kn: "ಮೈಕ್ ಒತ್ತಿ ಮಾತನಾಡಿ", en: "Tap the mic and speak" },
  examples: { kn: "ಉದಾಹರಣೆ", en: "For example" },
  listening: { kn: "ಕೇಳುತ್ತಿದ್ದೇವೆ…", en: "Listening…" },
  tapStop: { kn: "ನಿಲ್ಲಿಸಲು ಮತ್ತೆ ಒತ್ತಿ", en: "Tap again to stop" },
  understanding: { kn: "ಅರ್ಥಮಾಡಿಕೊಳ್ಳುತ್ತಿದ್ದೇವೆ…", en: "Understanding…" },
  heardRight: { kn: "ನಾವು ಸರಿಯಾಗಿ ಕೇಳಿದೆವೇ?", en: "Did we hear you right?" },
  youSaid: { kn: "ನೀವು ಹೇಳಿದ್ದು", en: "You said" },
  edit: { kn: "ತಿದ್ದಿ", en: "Edit" },
  sayAgain: { kn: "ಮತ್ತೆ ಹೇಳಿ", en: "Say again" },
  getAnswer: { kn: "ಉತ್ತರ ಪಡೆಯಿರಿ", en: "Get answer" },
  notHeard: {
    kn: "ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಮಾತು ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ, ಅಥವಾ ಒಂದು ಬಟನ್ ಒತ್ತಿ.",
    en: "Sorry, we could not hear you clearly. Please say it again, or tap a button.",
  },
  micBlocked: {
    kn: "ಮೈಕ್ ಬಳಸಲು ಅನುಮತಿ ಇಲ್ಲ. ಫೋನ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿ ನೀಡಿ, ಅಥವಾ ಕೆಳಗೆ ಬರೆಯಿರಿ.",
    en: "The microphone is not allowed. Allow it in your browser settings, or type below.",
  },
  voiceDown: {
    kn: "ಧ್ವನಿ ಸೇವೆ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ದಯವಿಟ್ಟು ಕೆಳಗೆ ಬರೆಯಿರಿ.",
    en: "Voice is not available right now. Please type below.",
  },
  typeQ: { kn: "ಅಥವಾ ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ", en: "Or type your question" },
  send: { kn: "ಕಳುಹಿಸಿ", en: "Send" },
  thinking: { kn: "ಉತ್ತರ ಹುಡುಕುತ್ತಿದ್ದೇವೆ…", en: "Finding the answer…" },
  answer: { kn: "ಉತ್ತರ", en: "Answer" },
  hearAnswer: { kn: "ಉತ್ತರ ಕೇಳಿ", en: "Hear the answer" },
  audioFail: { kn: "ಧ್ವನಿ ಈಗ ಲಭ್ಯವಿಲ್ಲ", en: "Audio not available now" },
  source: { kn: "ಮೂಲ", en: "Source" },
  verified: { kn: "ಪರಿಶೀಲನೆ", en: "Verified" },
  helpful: { kn: "ಉಪಯುಕ್ತವಾಯಿತೇ?", en: "Was this helpful?" },
  thanks: { kn: "ಧನ್ಯವಾದ!", en: "Thank you!" },
  askMore: { kn: "ಇನ್ನಷ್ಟು ಕೇಳಿ", en: "Ask more" },
  followingUp: { kn: "ಹಿಂದಿನ ಪ್ರಶ್ನೆಗೆ ಮುಂದುವರಿಕೆ", en: "Continuing from" },
  newTopic: { kn: "ಹೊಸ ವಿಷಯ", en: "New topic" },
  expert: { kn: "ತಜ್ಞರಿಗೆ ಕರೆ", en: "Call expert" },
  call: { kn: "ಕರೆ ಮಾಡಿ", en: "Call" },
  all: { kn: "ಎಲ್ಲಾ", en: "All" },
  central: { kn: "ಕೇಂದ್ರ", en: "Central" },
  state: { kn: "ರಾಜ್ಯ", en: "State" },
  active: { kn: "ಚಾಲ್ತಿಯಲ್ಲಿದೆ", en: "Active" },
  unclear: { kn: "ಖಚಿತವಿಲ್ಲ", en: "Unclear" },
  schemesNote: {
    kn: "ಮಾಹಿತಿ ಮಾತ್ರ. ಅರ್ಹತೆಯನ್ನು ಇಲಾಖೆಯೇ ನಿರ್ಧರಿಸುತ್ತದೆ.",
    en: "Information only; the department decides eligibility.",
  },
  soonTitle: { kn: "ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿದೆ", en: "Coming soon" },
  soonBody: {
    kn: "ಈ ಸೇವೆ ಇನ್ನೂ ಸಿದ್ಧವಾಗಿಲ್ಲ. ಈಗ ಮಾಹಿತಿಗಾಗಿ ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್‌ಗೆ ಉಚಿತವಾಗಿ ಕರೆ ಮಾಡಿ.",
    en: "This is not ready yet. For now, call the Kisan Call Centre for free.",
  },
  error: {
    kn: "ಕ್ಷಮಿಸಿ, ಈಗ ಉತ್ತರ ನೀಡಲು ಆಗುತ್ತಿಲ್ಲ. ದಯವಿಟ್ಟು ಕಿಸಾನ್ ಕಾಲ್ ಸೆಂಟರ್‌ಗೆ ಕರೆ ಮಾಡಿ.",
    en: "Sorry, we cannot answer right now. Please call the Kisan Call Centre.",
  },
  loading: { kn: "ತೆರೆಯುತ್ತಿದೆ…", en: "Loading…" },
  history: { kn: "ನನ್ನ ಪ್ರಶ್ನೆಗಳು", en: "My questions" },
  handsFree: { kn: "ಕೈ ಬಳಸದೆ ಮಾತು", en: "Hands-free" },
  handsFreeHint: { kn: "ಪ್ರತಿ ಉತ್ತರದ ನಂತರ ಮತ್ತೆ ಕೇಳುತ್ತೇನೆ", en: "I listen again after each answer" },
  autoStop: { kn: "ನೀವು ಮಾತು ನಿಲ್ಲಿಸಿದಾಗ ನಾನೇ ನಿಲ್ಲಿಸುತ್ತೇನೆ", en: "I stop by myself when you stop talking" },
  sendingIn: { kn: "ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ", en: "Sending in" },
  cancel: { kn: "ನಿಲ್ಲಿಸಿ", en: "Cancel" },
  speak: { kn: "ಮಾತನಾಡಿ", en: "Speak" },
  readDoc: { kn: "ದಾಖಲೆ ಓದಿಸಿ", en: "Read a document" },
  readDocHint: { kn: "ಮಣ್ಣು ಪರೀಕ್ಷೆ ವರದಿ, ಯೋಜನೆ ಪತ್ರ… ಫೋಟೋ ಅಥವಾ PDF", en: "Soil test report, scheme notice… photo or PDF" },
  readingDoc: { kn: "ನಿಮ್ಮ ದಾಖಲೆ ಓದುತ್ತಿದ್ದೇವೆ… ಒಂದು ನಿಮಿಷ ಆಗಬಹುದು", en: "Reading your document… this can take a minute" },
  docTooBig: { kn: "ಫೈಲ್ ತುಂಬಾ ದೊಡ್ಡದು (5 MB ವರೆಗೆ ಮಾತ್ರ).", en: "The file is too big (up to 5 MB)." },
  docWrongType: { kn: "ಫೋಟೋ (JPG / PNG) ಅಥವಾ PDF ಮಾತ್ರ ಕಳುಹಿಸಿ.", en: "Please send a photo (JPG / PNG) or a PDF." },
  docFailed: { kn: "ದಾಖಲೆ ಓದಲು ಆಗಲಿಲ್ಲ. ಸ್ಪಷ್ಟ ಫೋಟೋದೊಂದಿಗೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", en: "Could not read the document. Please try again with a clear photo." },
  docText: { kn: "ದಾಖಲೆಯಿಂದ ಓದಿದ ಬರಹ", en: "Text read from your document" },
  docSent: { kn: "ದಾಖಲೆ", en: "Document" },
  searchHistory: { kn: "ಹಳೆಯ ಪ್ರಶ್ನೆ ಹುಡುಕಿ", en: "Search my questions" },
  noHistory: { kn: "ಇನ್ನೂ ಯಾವುದೇ ಪ್ರಶ್ನೆ ಇಲ್ಲ. ಮೈಕ್ ಒತ್ತಿ ಕೇಳಿ.", en: "No questions yet. Tap the mic to ask." },
  historyNote: { kn: "ಇವು ಈ ಫೋನ್‌ನಲ್ಲಿ ಮಾತ್ರ ಉಳಿಯುತ್ತವೆ.", en: "These are kept on this phone only." },
  deleteData: { kn: "ನನ್ನ ಮಾಹಿತಿ ಅಳಿಸಿ", en: "Delete my data" },
  deleteConfirm: {
    kn: "ನಿಮ್ಮ ಎಲ್ಲಾ ಪ್ರಶ್ನೆಗಳು ಮತ್ತು ಉತ್ತರಗಳನ್ನು ಈ ಫೋನ್ ಮತ್ತು ನಮ್ಮ ಸರ್ವರ್‌ನಿಂದ ಅಳಿಸಬೇಕೇ? ಇದನ್ನು ಹಿಂಪಡೆಯಲು ಆಗುವುದಿಲ್ಲ.",
    en: "Delete all your questions and answers from this phone and our server? This cannot be undone.",
  },
  deleted: { kn: "ನಿಮ್ಮ ಮಾಹಿತಿ ಅಳಿಸಲಾಗಿದೆ.", en: "Your data has been deleted." },
  deleteFailed: { kn: "ಈಗ ಅಳಿಸಲು ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", en: "Could not delete right now. Please try again." },
} as const satisfies Record<string, Record<Lang, string>>;

export type TextKey = keyof typeof TEXT;

export const t = (key: TextKey, lang: Lang) => TEXT[key][lang];

/** Big Kannada line with small English under it (English screens show one line). */
export function Bi({ k, lang, big = "text-lg", className = "" }: { k: TextKey; lang: Lang; big?: string; className?: string }) {
  return (
    <span className={`flex flex-col ${className}`}>
      <span className={`${big} font-bold leading-snug`}>{TEXT[k][lang]}</span>
      {lang !== "en" && <span className="text-[13px] font-normal text-muted">{TEXT[k].en}</span>}
    </span>
  );
}

export const telHref = (number: string) => `tel:${number.replace(/[^0-9+]/g, "")}`;

// ---------- icons (simple line icons, hidden from screen readers) ----------

const paths: Record<string, ReactNode> = {
  leaf: (
    <>
      <path d="M12 22V11" />
      <path d="M12 11C12 6 8 3 4 3c0 5 3 8 8 8z" />
      <path d="M12 14c0-4 3-7 8-7 0 4-3 7-8 7z" />
    </>
  ),
  doc: (
    <>
      <path d="M7 3h7l5 5v13H7z" />
      <path d="M14 3v5h5" />
      <path d="M10 13h6" />
      <path d="M10 17h6" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V10" />
      <path d="M10 20V4" />
      <path d="M16 20v-7" />
      <path d="M22 20H2" />
    </>
  ),
  cloud: (
    <>
      <path d="M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.3 1.5A3.5 3.5 0 0 0 7 18z" />
      <path d="M9 21l1-2M13 21l1-2" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0" />
      <path d="M12 18v3" />
    </>
  ),
  stop: <rect x="7" y="7" width="10" height="10" rx="2" />,
  home: (
    <>
      <path d="M3 11l9-7 9 7" />
      <path d="M5 10v10h14V10" />
    </>
  ),
  phone: <path d="M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2A18 18 0 0 1 3 5a2 2 0 0 1 2-2z" />,
  back: <path d="M15 5l-7 7 7 7" />,
  next: <path d="M9 5l7 7-7 7" />,
  play: <path d="M7 4l13 8-13 8z" />,
  pause: (
    <>
      <path d="M8 4v16" />
      <path d="M16 4v16" />
    </>
  ),
  replay: (
    <>
      <path d="M3 12a9 9 0 1 0 3-6.7" />
      <path d="M3 4v5h5" />
    </>
  ),
  speaker: (
    <>
      <path d="M4 9v6h4l5 4V5L8 9z" />
      <path d="M17 8a5 5 0 0 1 0 8" />
    </>
  ),
  check: <path d="M5 12l5 5 9-10" />,
  list: (
    <>
      <path d="M9 6h12M9 12h12M9 18h12" />
      <path d="M4 6h.5M4 12h.5M4 18h.5" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16M9 7V4h6v3" />
      <path d="M6 7l1 13h10l1-13" />
    </>
  ),
  up: <path d="M7 11v9H4v-9zM7 11l4-8a2 2 0 0 1 3 2l-1 5h6a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 1H7" />,
  down: <path d="M7 13V4H4v9zM7 13l4 8a2 2 0 0 0 3-2l-1-5h6a2 2 0 0 0 2-2l-2-7a2 2 0 0 0-2-1H7" />,
  send: (
    <>
      <path d="M22 2L11 13" />
      <path d="M22 2l-7 20-4-9-9-4z" />
    </>
  ),
  edit: (
    <>
      <path d="M4 20h4L19 9l-4-4L4 16z" />
    </>
  ),
  alert: (
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5" />
      <path d="M12 18v.5" />
    </>
  ),
};

export function Icon({ name, size = 22, color = "currentColor", className = "" }: { name: keyof typeof paths; size?: number; color?: string; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {paths[name]}
    </svg>
  );
}

export function Logo() {
  return (
    <span className="flex h-9 w-9 items-center justify-center rounded-[10px] bg-brand">
      <Icon name="leaf" size={20} color="#F2C14E" />
    </span>
  );
}
