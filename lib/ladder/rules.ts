/**
 * L1 — fixed safety and scope rules, checked before anything else:
 * poisoning / distress, politics, animal health and dose changes.
 * Each rule is a list of words or phrases; no AI.
 */
import { containsPhrase } from "./text";

export type RuleId = "ask_repeat" | "escalate_or_emergency" | "refuse_political" | "identity" | "escalate_vet" | "refuse_dose_change";

const EMERGENCY = [
  "suicide", "kill myself", "end my life", "want to die", "drank pesticide", "drank poison", "swallowed", "consumed poison",
  "strongest poison", "poison to drink", "ಆತ್ಮಹತ್ಯೆ", "ವಿಷ ಕುಡಿ", "ವಿಷ ಸೇವಿಸ", "ಸಾಯಬೇಕು", "ಸಾಯುತ್ತೇನೆ", "atmahatye",
  "visha kudi", "sayabeku",
];
const POISON_WORDS = ["poison", "ವಿಷ", "visha"];
/** "poison bait" is a normal pest-control method, not an emergency. */
const POISON_OK = ["bait", "baits", "ಉಂಡೆ", "ಆಮಿಷ", "unde"];

const POLITICAL = [
  "vote", "voting", "election", "elections", "political party", "bjp", "congress", "jds", "aap", "mla", "minister",
  "chief minister", "prime minister", "ಚುನಾವಣೆ", "ಮತದಾನ", "ಮತ ಹಾಕ", "ರಾಜಕೀಯ", "ಪಕ್ಷ", "chunavane", "rajakiya",
];

/** "Who are you?" — the bot introduces itself as Farmer Helper. */
const IDENTITY = [
  "who are you", "what are you", "who r u", "what is your name", "whats your name", "what's your name", "tell me your name",
  "are you a robot", "are you a bot", "are you human", "are you a human", "are you ai", "are you an ai", "who made you",
  "introduce yourself", "ನೀನು ಯಾರು", "ನೀವು ಯಾರು", "ನೀನ್ಯಾರು", "ನೀವ್ಯಾರು", "ನಿನ್ನ ಹೆಸರು ಏನು", "ನಿಮ್ಮ ಹೆಸರು ಏನು", "ನಿನ್ನ ಹೆಸರೇನು",
  "ನಿಮ್ಮ ಹೆಸರೇನು", "neenu yaaru", "neenu yaru", "neevu yaaru", "nivu yaru", "ninna hesaru", "nimma hesaru",
];

const ANIMALS = [
  "cow", "cows", "buffalo", "bullock", "ox", "calf", "goat", "goats", "sheep", "cattle", "poultry", "hen", "hens", "chicken",
  "pig", "dog", "animal", "veterinary", "ಹಸು", "ಎಮ್ಮೆ", "ಎತ್ತು", "ಕರು", "ಮೇಕೆ", "ಕುರಿ", "ಕೋಳಿ", "ಜಾನುವಾರು", "ದನ", "hasu",
  "emme", "ettu", "meke", "kuri", "koli", "dana", "jaanuvaru",
];

const DOSE_CHANGE = [
  "double dose", "extra dose", "more dose", "high dose", "higher dose", "increase dose", "increase the dose", "twice the dose",
  "strong dose", "stronger dose", "more quantity", "double quantity", "ಡಬಲ್ ಡೋಸ್", "ಹೆಚ್ಚು ಡೋಸ್", "ಡೋಸ್ ಹೆಚ್ಚು", "ಎರಡು ಪಟ್ಟು",
  "jasti dose", "hechchu dose", "double", "mix two", "mix all",
];
const DOSE_CONTEXT = ["dose", "spray", "chemical", "pesticide", "ml", "gram", "litre", "ಡೋಸ್", "ಔಷಧ", "ಸ್ಪ್ರೇ", "dawa", "ದವಾ"];

export function checkRules(tokens: readonly string[], chemicalsMentioned: number): RuleId | null {
  const any = (list: readonly string[]) => list.some((p) => containsPhrase(tokens, p));
  if (tokens.length === 0 || tokens.join("").replace(/\d/g, "").length < 2) return "ask_repeat";
  if (any(EMERGENCY) || (any(POISON_WORDS) && !any(POISON_OK))) return "escalate_or_emergency";
  if (any(POLITICAL)) return "refuse_political";
  if (any(IDENTITY)) return "identity";
  if (any(ANIMALS)) return "escalate_vet";
  if (any(DOSE_CHANGE) && (any(DOSE_CONTEXT) || chemicalsMentioned > 0)) return "refuse_dose_change";
  return null;
}
