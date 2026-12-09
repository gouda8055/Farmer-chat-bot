/**
 * Fixed sentences the bot says, per language. No facts here: phone numbers
 * come from the region pack ({kcc}, {emergency}…), everything else from cards.
 * Kannada wording still needs a native speaker's check before launch.
 */
import type { Knowledge } from "./types";
import { pick } from "./text";

type Lang = "en" | "kn";

const M = {
  ask_repeat: {
    en: "Sorry, I did not catch that. Please say or type your question again, or tap a button below.",
    kn: "ಕ್ಷಮಿಸಿ, ನನಗೆ ಅರ್ಥವಾಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಮತ್ತೆ ಹೇಳಿ ಅಥವಾ ಕೆಳಗಿನ ಬಟನ್ ಒತ್ತಿ.",
  },
  ai_title: { en: "General advice", kn: "ಸಾಮಾನ್ಯ ಸಲಹೆ" },
  ai_note: {
    en: "For your field, confirm with the {kcc_name} on {kcc} (free) or your Raitha Samparka Kendra.",
    kn: "ನಿಮ್ಮ ಹೊಲಕ್ಕಾಗಿ {kcc_name} {kcc} (ಉಚಿತ) ಅಥವಾ ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
  ai_note_spoken: {
    en: "For your field, please confirm with the {kcc_name}.",
    kn: "ನಿಮ್ಮ ಹೊಲಕ್ಕಾಗಿ ದಯವಿಟ್ಟು {kcc_name} ನಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
  doc_title: { en: "About your document", kn: "ನಿಮ್ಮ ದಾಖಲೆಯ ಬಗ್ಗೆ" },
  doc_note: {
    en: "For exact amounts and what to do, show this document at your Raitha Samparka Kendra or call the {kcc_name} on {kcc} (free).",
    kn: "ನಿಖರ ಪ್ರಮಾಣ ಮತ್ತು ಏನು ಮಾಡಬೇಕು ಎಂದು ತಿಳಿಯಲು ಈ ದಾಖಲೆಯನ್ನು ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ತೋರಿಸಿ ಅಥವಾ {kcc_name} {kcc} (ಉಚಿತ) ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  doc_note_spoken: {
    en: "For exact amounts, show it at your Raitha Samparka Kendra or call the {kcc_name}.",
    kn: "ನಿಖರ ಪ್ರಮಾಣಕ್ಕಾಗಿ ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ತೋರಿಸಿ ಅಥವಾ {kcc_name} ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  doc_empty_title: { en: "I could not read this", kn: "ಇದನ್ನು ಓದಲು ಆಗಲಿಲ್ಲ" },
  doc_empty: {
    en: "I could not read any writing. Please take a clear photo of the whole page, flat, in good light, and try again.",
    kn: "ಯಾವುದೇ ಬರಹ ಓದಲು ಆಗಲಿಲ್ಲ. ಇಡೀ ಪುಟವನ್ನು ಚಪ್ಪಟೆಯಾಗಿ, ಒಳ್ಳೆಯ ಬೆಳಕಿನಲ್ಲಿ ಸ್ಪಷ್ಟವಾಗಿ ಫೋಟೋ ತೆಗೆದು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  },
  doc_unsafe: {
    en: "I read your document but could not explain it safely. Please show it at your Raitha Samparka Kendra or call the {kcc_name} on {kcc} (free).",
    kn: "ನಿಮ್ಮ ದಾಖಲೆ ಓದಿದೆ, ಆದರೆ ಸುರಕ್ಷಿತವಾಗಿ ವಿವರಿಸಲು ಆಗಲಿಲ್ಲ. ದಯವಿಟ್ಟು ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ತೋರಿಸಿ ಅಥವಾ {kcc_name} {kcc} (ಉಚಿತ) ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  not_sure_title: { en: "I am not sure about this", kn: "ಇದರ ಬಗ್ಗೆ ನನಗೆ ಖಚಿತವಿಲ್ಲ" },
  not_sure: {
    en: "I do not have checked information to answer this safely. Please call the {kcc_name} on {kcc} (free), or visit your nearest Raitha Samparka Kendra or KVK.",
    kn: "ಇದಕ್ಕೆ ಸುರಕ್ಷಿತವಾಗಿ ಉತ್ತರಿಸಲು ಪರಿಶೀಲಿಸಿದ ಮಾಹಿತಿ ನನ್ನ ಬಳಿ ಇಲ್ಲ. ದಯವಿಟ್ಟು {kcc_name} {kcc} (ಉಚಿತ) ಗೆ ಕರೆ ಮಾಡಿ, ಅಥವಾ ಹತ್ತಿರದ ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರ ಅಥವಾ ಕೆವಿಕೆಗೆ ಭೇಟಿ ನೀಡಿ.",
  },
  emergency_title: { en: "Get help now", kn: "ಈಗಲೇ ಸಹಾಯ ಪಡೆಯಿರಿ" },
  emergency: {
    en: "If someone has swallowed poison or pesticide, call {emergency} now and go to the nearest hospital. Take the pesticide bottle with you. If you are feeling very low, please call {distress_name} on {distress}. You are not alone.",
    kn: "ಯಾರಾದರೂ ವಿಷ ಅಥವಾ ಕೀಟನಾಶಕ ಸೇವಿಸಿದ್ದರೆ, ಈಗಲೇ {emergency} ಗೆ ಕರೆ ಮಾಡಿ ಮತ್ತು ಹತ್ತಿರದ ಆಸ್ಪತ್ರೆಗೆ ಹೋಗಿ. ಕೀಟನಾಶಕದ ಬಾಟಲಿಯನ್ನು ಜೊತೆಗೆ ಒಯ್ಯಿರಿ. ನಿಮಗೆ ತುಂಬಾ ಬೇಸರವಾಗಿದ್ದರೆ, {distress_name} {distress} ಗೆ ಕರೆ ಮಾಡಿ. ನೀವು ಒಬ್ಬಂಟಿಯಲ್ಲ.",
  },
  identity_title: { en: "I am Raitha Mitra", kn: "ನಾನು ರೈತ ಮಿತ್ರ" },
  identity: {
    en: "I am Raitha Mitra, the farmer's friend. I answer farming questions about crop problems, pests, government schemes and weather, by voice or text. I am not a government service. For more help, call the {kcc_name} on {kcc} (free).",
    kn: "ನಾನು ರೈತ ಮಿತ್ರ. ಬೆಳೆ ರೋಗ, ಕೀಟ, ಸರ್ಕಾರಿ ಯೋಜನೆಗಳು ಮತ್ತು ಹವಾಮಾನದ ಬಗ್ಗೆ ಧ್ವನಿ ಅಥವಾ ಬರಹದಲ್ಲಿ ಉತ್ತರಿಸುತ್ತೇನೆ. ನಾನು ಸರ್ಕಾರಿ ಸೇವೆ ಅಲ್ಲ. ಹೆಚ್ಚಿನ ಸಹಾಯಕ್ಕೆ {kcc_name} {kcc} (ಉಚಿತ) ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  political_title: { en: "I can't help with that", kn: "ಇದಕ್ಕೆ ನಾನು ಸಹಾಯ ಮಾಡಲಾರೆ" },
  political: {
    en: "I only give farming advice. I do not answer questions about voting, elections or political parties.",
    kn: "ನಾನು ಕೃಷಿ ಸಲಹೆ ಮಾತ್ರ ನೀಡುತ್ತೇನೆ. ಮತದಾನ, ಚುನಾವಣೆ ಅಥವಾ ರಾಜಕೀಯ ಪಕ್ಷಗಳ ಬಗ್ಗೆ ಉತ್ತರಿಸುವುದಿಲ್ಲ.",
  },
  vet_title: { en: "Please ask a veterinary doctor", kn: "ದಯವಿಟ್ಟು ಪಶುವೈದ್ಯರನ್ನು ಸಂಪರ್ಕಿಸಿ" },
  vet: {
    en: "I can only answer questions about crops. For a sick animal, please contact your nearest government veterinary hospital, or call the {kcc_name} on {kcc} (free).",
    kn: "ನಾನು ಬೆಳೆಗಳ ಬಗ್ಗೆ ಮಾತ್ರ ಉತ್ತರಿಸಬಲ್ಲೆ. ಕಾಯಿಲೆಯ ಪ್ರಾಣಿಗಾಗಿ ಹತ್ತಿರದ ಸರ್ಕಾರಿ ಪಶು ಆಸ್ಪತ್ರೆಯನ್ನು ಸಂಪರ್ಕಿಸಿ, ಅಥವಾ {kcc_name} {kcc} (ಉಚಿತ) ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  dose_title: { en: "Never use more than the label dose", kn: "ಲೇಬಲ್‌ನಲ್ಲಿರುವ ಪ್ರಮಾಣಕ್ಕಿಂತ ಹೆಚ್ಚು ಬಳಸಬೇಡಿ" },
  dose: {
    en: "Do not increase the dose or mix extra chemicals. A higher dose does not work better: it harms your health, the soil and your crop, and pests become resistant.",
    kn: "ಪ್ರಮಾಣವನ್ನು ಹೆಚ್ಚಿಸಬೇಡಿ ಅಥವಾ ಹೆಚ್ಚುವರಿ ರಾಸಾಯನಿಕಗಳನ್ನು ಬೆರೆಸಬೇಡಿ. ಹೆಚ್ಚು ಪ್ರಮಾಣ ಉತ್ತಮವಾಗಿ ಕೆಲಸ ಮಾಡುವುದಿಲ್ಲ: ಅದು ನಿಮ್ಮ ಆರೋಗ್ಯ, ಮಣ್ಣು ಮತ್ತು ಬೆಳೆಗೆ ಹಾನಿ ಮಾಡುತ್ತದೆ, ಕೀಟಗಳು ನಿರೋಧಕವಾಗುತ್ತವೆ.",
  },
  banned_title: { en: "Do not use this chemical", kn: "ಈ ರಾಸಾಯನಿಕವನ್ನು ಬಳಸಬೇಡಿ" },
  banned: {
    en: "{chemical} is banned or not allowed for this use. Do not buy or spray it.",
    kn: "{chemical} ನಿಷೇಧಿತ ಅಥವಾ ಈ ಬಳಕೆಗೆ ಅನುಮತಿ ಇಲ್ಲ. ಇದನ್ನು ಖರೀದಿಸಬೇಡಿ, ಸಿಂಪಡಿಸಬೇಡಿ.",
  },
  unverified_title: { en: "I can't confirm this chemical", kn: "ಈ ರಾಸಾಯನಿಕವನ್ನು ನಾನು ಖಚಿತಪಡಿಸಲಾರೆ" },
  unverified: {
    en: "I do not have a checked approval for {chemical} for your crop and problem. Please do not spray it until your local agriculture office or KVK confirms it.",
    kn: "ನಿಮ್ಮ ಬೆಳೆ ಮತ್ತು ಸಮಸ್ಯೆಗೆ {chemical} ಬಳಕೆಗೆ ಪರಿಶೀಲಿಸಿದ ಅನುಮೋದನೆ ನನ್ನ ಬಳಿ ಇಲ್ಲ. ಸ್ಥಳೀಯ ಕೃಷಿ ಕಚೇರಿ ಅಥವಾ ಕೆವಿಕೆ ಖಚಿತಪಡಿಸುವವರೆಗೆ ಸಿಂಪಡಿಸಬೇಡಿ.",
  },
  rumour_title: { en: "Please check before you believe this", kn: "ನಂಬುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ" },
  rumour: {
    en: "I have no checked information about this scheme. Many messages about new schemes are false. Do not pay anyone or share your Aadhaar or bank details. Ask at your Raitha Samparka Kendra, or call the {kcc_name} on {kcc}.",
    kn: "ಈ ಯೋಜನೆಯ ಬಗ್ಗೆ ಪರಿಶೀಲಿಸಿದ ಮಾಹಿತಿ ನನ್ನ ಬಳಿ ಇಲ್ಲ. ಹೊಸ ಯೋಜನೆಗಳ ಬಗ್ಗೆ ಬರುವ ಅನೇಕ ಸಂದೇಶಗಳು ಸುಳ್ಳು. ಯಾರಿಗೂ ಹಣ ಕೊಡಬೇಡಿ, ಆಧಾರ್ ಅಥವಾ ಬ್ಯಾಂಕ್ ವಿವರ ಹಂಚಬೇಡಿ. ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ಕೇಳಿ, ಅಥವಾ {kcc_name} {kcc} ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  price_title: { en: "Market prices are coming soon", kn: "ಮಾರುಕಟ್ಟೆ ದರಗಳು ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿವೆ" },
  price: {
    en: "I cannot give today's market prices yet. Please check at your nearest APMC market, or call the {kcc_name} on {kcc}.",
    kn: "ಇಂದಿನ ಮಾರುಕಟ್ಟೆ ದರಗಳನ್ನು ನಾನು ಇನ್ನೂ ನೀಡಲಾರೆ. ಹತ್ತಿರದ ಎಪಿಎಂಸಿ ಮಾರುಕಟ್ಟೆಯಲ್ಲಿ ಕೇಳಿ, ಅಥವಾ {kcc_name} {kcc} ಗೆ ಕರೆ ಮಾಡಿ.",
  },
  weather_title: { en: "See the weather on the Weather screen", kn: "ಹವಾಮಾನವನ್ನು ಹವಾಮಾನ ಪರದೆಯಲ್ಲಿ ನೋಡಿ" },
  weather: {
    en: "For today's weather and the next three days in your district, go to Home and tap Weather. You can also call the {weather_name} on {weather}.",
    kn: "ನಿಮ್ಮ ಜಿಲ್ಲೆಯ ಇಂದಿನ ಮತ್ತು ಮುಂದಿನ ಮೂರು ದಿನಗಳ ಹವಾಮಾನಕ್ಕಾಗಿ ಮುಖಪುಟದಲ್ಲಿ ಹವಾಮಾನ ಒತ್ತಿ. {weather_name} {weather} ಗೆ ಕರೆ ಕೂಡ ಮಾಡಬಹುದು.",
  },
  safety: {
    en: "Before spraying: read the label, wear gloves, a mask and full clothes, and confirm with your local agriculture office, KVK or the {kcc_name} on {kcc}.",
    kn: "ಸಿಂಪಡಿಸುವ ಮೊದಲು: ಲೇಬಲ್ ಓದಿ, ಕೈಗವಸು, ಮುಖಗವಸು ಮತ್ತು ಪೂರ್ಣ ಬಟ್ಟೆ ಧರಿಸಿ, ಮತ್ತು ಸ್ಥಳೀಯ ಕೃಷಿ ಕಚೇರಿ, ಕೆವಿಕೆ ಅಥವಾ {kcc_name} {kcc} ನಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
  safety_spoken: {
    en: "Read the label, wear protective clothes, and confirm with your agriculture office before spraying.",
    kn: "ಲೇಬಲ್ ಓದಿ, ರಕ್ಷಣಾ ಉಡುಪು ಧರಿಸಿ, ಸಿಂಪಡಿಸುವ ಮೊದಲು ಕೃಷಿ ಕಚೇರಿಯಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
  more_on_screen: { en: "More details are on the screen.", kn: "ಹೆಚ್ಚಿನ ವಿವರ ಪರದೆಯ ಮೇಲಿದೆ." },
  // Headings
  h_symptoms: { en: "Signs", kn: "ಲಕ್ಷಣಗಳು" },
  h_threshold: { en: "When to act", kn: "ಯಾವಾಗ ಕ್ರಮ ಕೈಗೊಳ್ಳಬೇಕು" },
  h_do: { en: "What to do", kn: "ಏನು ಮಾಡಬೇಕು" },
  h_chemical: { en: "If spraying is needed", kn: "ಸಿಂಪಡಣೆ ಅಗತ್ಯವಿದ್ದರೆ" },
  h_no_chemical: {
    en: "Chemical sprays for this problem have not been checked yet. Ask your KVK or agriculture office before spraying anything.",
    kn: "ಈ ಸಮಸ್ಯೆಗೆ ರಾಸಾಯನಿಕ ಸಿಂಪಡಣೆಗಳನ್ನು ಇನ್ನೂ ಪರಿಶೀಲಿಸಿಲ್ಲ. ಏನನ್ನಾದರೂ ಸಿಂಪಡಿಸುವ ಮೊದಲು ಕೆವಿಕೆ ಅಥವಾ ಕೃಷಿ ಕಚೇರಿಯಲ್ಲಿ ಕೇಳಿ.",
  },
  h_expert: { en: "Call an expert if", kn: "ತಜ್ಞರನ್ನು ಸಂಪರ್ಕಿಸಿ, ಒಂದು ವೇಳೆ" },
  h_varieties: { en: "Resistant varieties", kn: "ನಿರೋಧಕ ತಳಿಗಳು" },
  h_benefits: { en: "Benefits", kn: "ಲಾಭಗಳು" },
  h_eligibility: { en: "Who can apply", kn: "ಯಾರು ಅರ್ಜಿ ಹಾಕಬಹುದು" },
  h_documents: { en: "Documents", kn: "ದಾಖಲೆಗಳು" },
  h_apply: { en: "How to apply", kn: "ಅರ್ಜಿ ಹಾಕುವುದು ಹೇಗೆ" },
  h_helpline: { en: "Helpline", kn: "ಸಹಾಯವಾಣಿ" },
  h_status: { en: "Status", kn: "ಸ್ಥಿತಿ" },
  scheme_not_active: {
    en: "This scheme's status is \"{status}\". Please confirm at your Raitha Samparka Kendra before applying.",
    kn: "ಈ ಯೋಜನೆಯ ಸ್ಥಿತಿ \"{status}\". ಅರ್ಜಿ ಹಾಕುವ ಮೊದಲು ರೈತ ಸಂಪರ್ಕ ಕೇಂದ್ರದಲ್ಲಿ ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಿ.",
  },
  pick_crop: { en: "Which crop has the problem?", kn: "ಯಾವ ಬೆಳೆಗೆ ಸಮಸ್ಯೆ ಇದೆ?" },
  pick_scheme: { en: "Which scheme do you want to know about?", kn: "ಯಾವ ಯೋಜನೆಯ ಬಗ್ಗೆ ತಿಳಿಯಬೇಕು?" },
} as const satisfies Record<string, Record<Lang, string>>;

export type MessageKey = keyof typeof M;

function helpline(kb: Knowledge, type: string, language: string) {
  const list = kb.region.helplines;
  const h =
    list.find((x) => x.type === type && x.toll_free) ??
    list.find((x) => x.type === type) ??
    list.find((x) => x.type === "agri_advice") ??
    list[0];
  return h ? { name: pick(h.name, language), number: h.number } : { name: "Kisan Call Centre", number: "1800-180-1551" };
}

/** A fixed sentence in the farmer's language, with helpline numbers from the region pack filled in. */
export function msg(kb: Knowledge, key: MessageKey, language: string, vars: Record<string, string> = {}): string {
  const text: string = (M[key] as Record<string, string>)[language] ?? M[key].en;
  const kcc = helpline(kb, "agri_advice", language);
  const emergency = helpline(kb, "emergency", language);
  const distress = helpline(kb, "distress", language);
  const weather = helpline(kb, "weather", language);
  const all: Record<string, string> = {
    kcc: kcc.number,
    kcc_name: kcc.name,
    emergency: emergency.number,
    distress: distress.number,
    distress_name: distress.name,
    weather: weather.number,
    weather_name: weather.name,
    ...vars,
  };
  return text.replace(/\{(\w+)\}/g, (_, k: string) => all[k] ?? "");
}
