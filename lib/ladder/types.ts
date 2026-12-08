import type {
  CropEntry,
  DecisionTreeBody,
  DiseaseCardBody,
  FaqItemBody,
  LexiconEntry,
  PesticideRegistryEntry,
  RegionPack,
  SchemeCardBody,
} from "@/lib/db/schemas";

/** A published card as the ladder sees it. */
export type Published<T, K extends string> = {
  type: K;
  id: string;
  region_code: string | null;
  body: T;
  version: number;
  last_verified: string | null;
};

export type DiseaseItem = Published<DiseaseCardBody, "disease">;
export type SchemeItem = Published<SchemeCardBody, "scheme">;
export type FaqItem = Published<FaqItemBody, "faq">;
export type TreeItem = Published<DecisionTreeBody, "decision_tree">;
export type AnyItem = DiseaseItem | SchemeItem | FaqItem | TreeItem;

/**
 * Everything the bot may use for one region. Only PUBLISHED cards are in here
 * (safety rule 6); the registry and lexicon are complete.
 */
export type Knowledge = {
  region: RegionPack;
  diseases: DiseaseItem[];
  schemes: SchemeItem[];
  faqs: FaqItem[];
  trees: TreeItem[];
  registry: PesticideRegistryEntry[];
  lexicon: LexiconEntry[];
  crops: CropEntry[];
  /** source id -> title */
  sources: Map<string, string>;
};

export type LadderLevel = "L0" | "L1" | "L2" | "L3" | "L4" | "L5" | "L6" | "L7" | "L8";

/** What a button sends back when tapped. */
export type Choice =
  | { kind: "tree"; tree_id: string | null; next: string }
  | { kind: "card"; card_type: "disease" | "scheme"; card_id: string };

export type AnswerSource = {
  card_type: string;
  card_id: string;
  version: number;
  source_name: string;
  last_verified: string | null;
};

/**
 * One block of an answer. `style` tells the screen how to lay it out
 * (numbered steps, small chips, a yellow warning box, a highlighted benefit).
 */
export type SectionStyle = "steps" | "chips" | "warning" | "highlight";
export type Section = { heading?: string; items: string[]; style?: SectionStyle };

export type TraceStep = { level: LadderLevel; note: string };

export type Answer = {
  language: string;
  level: LadderLevel;
  title: string;
  sections: Section[];
  /** Read-aloud version: short, ≤ 400 characters. */
  spoken: string;
  sources: AnswerSource[];
  buttons: { label: string; choice: Choice }[];
  escalated: boolean;
  escalation_reason?: string;
  /** Which safety / scope rule answered, e.g. refuse_political. */
  rule?: string;
  /** What content answered, e.g. card:PADDY-BLAST, faq:FAQ-PMKISAN-AMOUNT, tree:TREE-TUR-WILTING. */
  matched?: string;
  /** Chemical ingredients this answer is allowed to name (checked by the validators). */
  allowed_chemicals: string[];
  /** True when the answer recommends a chemical: it must end with the safety line. */
  chemical_advice: boolean;
  trace: TraceStep[];
  /** Remembered for the next question (follow-ups). */
  context?: FollowUp;
};

/**
 * What the bot remembers from the last answer, so a follow-up question
 * ("and how much water?") is read together with it. Sent back by the browser.
 */
export type FollowUp = { question: string; matched: string | null; crops: string[] };

export type Question =
  | { text: string; choice?: undefined; previous?: FollowUp | null }
  | { text?: undefined; choice: Choice; previous?: FollowUp | null };
