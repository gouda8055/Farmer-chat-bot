/**
 * The only fixed screen texts that can be read aloud (besides the bot's own answers).
 * A short list on purpose: the read-aloud service cannot be used to speak any text someone sends.
 */
export const UI_SPEECH = {
  consent: {
    en: "We use your voice only to understand your question. The recording is not kept. Your questions and answers are saved without your name or phone number, to improve the advice.",
    kn: "ನಿಮ್ಮ ಪ್ರಶ್ನೆಯನ್ನು ಅರ್ಥಮಾಡಿಕೊಳ್ಳಲು ಮಾತ್ರ ನಿಮ್ಮ ಧ್ವನಿಯನ್ನು ಬಳಸುತ್ತೇವೆ. ಧ್ವನಿಮುದ್ರಣವನ್ನು ಇಟ್ಟುಕೊಳ್ಳುವುದಿಲ್ಲ. ಸಲಹೆಯನ್ನು ಉತ್ತಮಗೊಳಿಸಲು ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಮತ್ತು ಉತ್ತರಗಳನ್ನು ನಿಮ್ಮ ಹೆಸರು ಅಥವಾ ಫೋನ್ ಸಂಖ್ಯೆ ಇಲ್ಲದೆ ಉಳಿಸಲಾಗುತ್ತದೆ.",
  },
  ask_again: {
    en: "Sorry, we could not hear you clearly. Please say it again, or tap a button.",
    kn: "ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಮಾತು ಸರಿಯಾಗಿ ಕೇಳಿಸಲಿಲ್ಲ. ದಯವಿಟ್ಟು ಮತ್ತೊಮ್ಮೆ ಹೇಳಿ, ಅಥವಾ ಒಂದು ಬಟನ್ ಒತ್ತಿ.",
  },
} as const satisfies Record<string, { en: string; kn: string }>;

export type UiSpeechKey = keyof typeof UI_SPEECH;

export function uiSpeech(key: string, language: string): string | null {
  if (!Object.hasOwn(UI_SPEECH, key)) return null;
  const t = UI_SPEECH[key as UiSpeechKey] as Record<string, string>;
  return t[language] ?? t.en;
}
