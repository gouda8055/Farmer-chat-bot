/**
 * The shape of every piece of content, written once with Zod.
 * Used by: the content import (checks the research files), the admin editor
 * (builds the form and shows errors) and later the answer ladder.
 *
 * The research files in content/ use their own layout; lib/db/pack.ts turns
 * them into these shapes. Text that farmers see is always "localized":
 * { "en": "...", "kn": "..." } with one entry per language, so new states
 * only add languages, never new fields.
 *
 * `.meta({ title, description, widget })` gives the admin form its labels.
 * widget: "localized" -> one text box per language
 *         "textarea"  -> a bigger text box
 */
import { z } from "zod";

// ---------- small building blocks ----------

export const LanguageCode = z
  .string()
  .regex(/^[a-z]{2,3}$/, "Use a 2–3 letter language code, e.g. en or kn")
  .meta({ title: "Language code" });

export const RegionCode = z
  .string()
  .regex(/^[a-z]{2,3}$/, "Region code: 2–3 lowercase letters, e.g. ka")
  .meta({ title: "Region code" });

/** Card IDs are written in capitals, e.g. PADDY-BLAST or C-PM-KISAN. */
export const CardId = z
  .string()
  .regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/, "Use CAPITAL English letters, numbers and dashes, e.g. PADDY-BLAST")
  .meta({ title: "Card ID" });

/** IDs of sources, crops and registry entries, e.g. uasr_pop, tur, ban_paraquat. */
export const RefId = z
  .string()
  .regex(/^[a-z0-9]+([_-][a-z0-9]+)*$/, "Use lowercase English letters, numbers, - and _ only, e.g. uasr_pop")
  .meta({ title: "ID" });

export const CropId = RefId.meta({ title: "Crop ID", description: 'From the crop list, e.g. tur or paddy. Use "any" for every crop.' });
export const SourceId = RefId.meta({ title: "Source ID", description: "From the source list, e.g. uasr_pop" });

export const IsoDate = z.iso.date({ error: "Use a date like 2026-12-31" }).meta({ title: "Date" });

const NonEmpty = z.string().trim().min(1, "This cannot be empty");

const Lowercase = z
  .string()
  .trim()
  .min(1, "This cannot be empty")
  .refine((s) => s === s.toLowerCase(), "Write this in lowercase");

/** Text in several languages: { "en": "...", "kn": "..." } */
export const Localized = z
  .record(LanguageCode, NonEmpty)
  .refine((v) => Object.keys(v).length > 0, "Add text in at least one language")
  .meta({ widget: "localized" });

const localizedItems = (title: string, description?: string) =>
  z.array(Localized.meta({ title: "Text" })).meta({ title, description });

const Strings = (title: string, description?: string) => z.array(NonEmpty).meta({ title, description });

const Notice = z
  .string()
  .optional()
  .meta({
    title: "Warning label",
    description: 'For example "SAMPLE — NOT VERIFIED". A card whose label contains SAMPLE can never be published.',
  });

const Notes = z
  .string()
  .nullable()
  .meta({ title: "Notes for reviewers (never shown to farmers)", widget: "textarea" });

/** Has a native speaker checked the text in each language? */
export const NativeReview = z
  .array(
    z.object({
      language: LanguageCode,
      status: z.enum(["needs_native_review", "reviewed"]).meta({ title: "Status" }),
    }),
  )
  .meta({
    title: "Native-speaker check of each language",
    description: "Every language except English must be marked reviewed by a native speaker before publishing.",
  });
export type NativeReview = z.infer<typeof NativeReview>;

// ---------- shared reference lists ----------

export const SourceEntry = z.object({
  id: RefId,
  title: NonEmpty.meta({ title: "Title" }),
  url: z.url("Must be a full web address").meta({ title: "Web address" }),
  type: NonEmpty.meta({ title: "Kind of source", description: "e.g. official_portal, package_of_practices, gazette" }),
  note: z.string().optional().meta({ title: "Note" }),
});
export type SourceEntry = z.infer<typeof SourceEntry>;

export const CropEntry = z.object({
  id: RefId,
  name: Localized.meta({ title: "Crop name" }),
  aliases: Strings("Other names farmers use"),
  scientific: z.string().nullable().meta({ title: "Scientific name" }),
  native_review: NativeReview,
});
export type CropEntry = z.infer<typeof CropEntry>;

// ---------- region pack ----------

export const RegionStatus = z.enum(["active", "active_draft", "stub", "inactive"]);
export type RegionStatus = z.infer<typeof RegionStatus>;

/** Only active regions are offered to farmers; their languages must be filled in on shared cards. */
export function isActiveRegion(status: string): boolean {
  return status === "active" || status === "active_draft";
}

export const RegionPack = z
  .object({
    code: RegionCode,
    name: Localized.meta({ title: "Region name" }),
    status: RegionStatus.meta({ title: "Status", description: "stub / inactive regions are hidden from farmers." }),
    languages: z
      .array(
        z.object({
          code: LanguageCode,
          default: z.boolean(),
          tts_voice: z.string().nullable().meta({ title: "Text-to-speech voice" }),
        }),
      )
      .min(1, "A region needs at least one language"),
    helplines: z.array(
      z.object({
        name: Localized,
        number: z.string().regex(/^[0-9 +-]{3,20}$/, "Phone number: digits, spaces, + and - only"),
        type: NonEmpty,
        toll_free: z.boolean(),
      }),
    ),
    districts: Strings("Districts"),
    mandis: z.object({ note: z.string().nullable(), list: Strings("Market names (Agmarknet spelling)") }),
    price_source: z.object({ source_ref: SourceId, resource_id: NonEmpty, state_filter: NonEmpty }).nullable(),
    weather_source: z
      .object({ primary: NonEmpty, fallback: z.string().nullable(), source_ref: SourceId.nullable() })
      .nullable(),
    crops_priority: z.array(CropId),
    crop_calendars: z.record(z.string(), z.array(z.object({ period: NonEmpty, text: Localized }))),
    calendar_status: z.string().nullable(),
    agro_climatic_note: z.string().nullable(),
    content_notes: z.record(z.string(), z.string()),
    todo: z.array(z.string()),
  })
  .superRefine((pack, ctx) => {
    const langs = pack.languages.map((l) => l.code);
    if (new Set(langs).size !== langs.length) {
      ctx.addIssue({ code: "custom", path: ["languages"], message: "A language is listed twice" });
    }
    if (pack.languages.filter((l) => l.default).length > 1) {
      ctx.addIssue({ code: "custom", path: ["languages"], message: "Only one language can be the default" });
    }
    // When unsure, the bot sends farmers to a helpline (safety rule 5), so a live region needs one.
    if (isActiveRegion(pack.status) && pack.helplines.length === 0) {
      ctx.addIssue({ code: "custom", path: ["helplines"], message: "An active region needs at least one helpline" });
    }
  });
export type RegionPack = z.infer<typeof RegionPack>;

export function defaultLanguage(pack: Pick<RegionPack, "languages">): string {
  return (pack.languages.find((l) => l.default) ?? pack.languages[0]).code;
}

// ---------- disease / pest / deficiency card ----------

export const IpmItem = z
  .object({
    text: Localized.meta({ title: "What to do" }),
    dose_text: z.string().optional().meta({ title: "Amount / rate (copied word-for-word from the source)" }),
    source_ref: SourceId,
    needs_pop_check: z.boolean().optional().meta({ title: "Still needs checking against the Package of Practices" }),
  })
  .meta({ title: "Practice" });

export const ChemicalOption = z
  .object({
    active: NonEmpty.meta({ title: "Product as written on the label", description: "e.g. Tricyclazole 75 WP" }),
    ingredient: Lowercase.meta({
      title: "Active ingredient (for the safety checks)",
      description: "Lowercase, without the strength, e.g. tricyclazole",
    }),
    dose_text: NonEmpty.meta({
      title: "Dose (copied word-for-word from the source)",
      description: "Never type a dose from memory. Copy it exactly from the label or official source.",
      widget: "textarea",
    }),
    phi_text: z.string().optional().meta({ title: "Waiting period before harvest (PHI)" }),
    note: z.string().optional().meta({ title: "Note" }),
    source_ref: SourceId,
    registry_ref: RefId.nullable().meta({
      title: "Pesticide registry entry",
      description: "The registry entry that approves this ingredient for this exact crop + problem, e.g. reg_tricyclazole",
    }),
    cibrc_label_verified: z.boolean().meta({ title: "Checked against the current CIB&RC label claim" }),
    pop_match_verified: z.boolean().meta({ title: "Matches the current UAS Package of Practices" }),
  })
  .superRefine((c, ctx) => {
    if (!c.active.toLowerCase().startsWith(c.ingredient)) {
      ctx.addIssue({
        code: "custom",
        path: ["ingredient"],
        message: `Must be the start of the product name ("${c.active}")`,
      });
    }
  })
  .meta({ title: "Chemical option" });
export type ChemicalOption = z.infer<typeof ChemicalOption>;

export const DiseaseCardBody = z.object({
  notice: Notice,
  problem_type: z.enum(["disease", "pest", "deficiency"]).meta({ title: "Type of problem" }),
  crop: z
    .object({
      id: CropId,
      name: Localized.meta({ title: "Crop name" }),
      aliases: Strings("Other names for the crop"),
    })
    .meta({ title: "Crop" }),
  name: Localized.meta({ title: "Problem name" }),
  scientific_name: z.string().nullable().meta({ title: "Scientific name" }),
  local_names: Strings("Local names farmers use"),
  cause: z
    .object({
      type: NonEmpty.meta({ title: "Kind of cause", description: "e.g. fungus, insect, virus, nutrient" }),
      text: Localized.meta({ title: "Cause" }),
    })
    .meta({ title: "Cause" }),
  seasons: z.array(z.enum(["kharif", "rabi", "summer"])).meta({ title: "Seasons" }),
  symptoms: localizedItems("Symptoms").min(1, "Add at least one symptom"),
  lookalikes: z.array(CardId).meta({ title: "Looks similar to (card IDs)" }),
  decision_questions: z
    .array(
      z.object({
        question: Localized.meta({ title: "Question to ask the farmer" }),
        yes: CardId.meta({ title: "If yes, it is (card ID)" }),
        no: CardId.meta({ title: "If no, it is (card ID)" }),
      }),
    )
    .meta({ title: "Questions to tell lookalikes apart" }),
  etl: z
    .object({ text: Localized.meta({ title: "Threshold" }), source_ref: SourceId })
    .nullable()
    .meta({ title: "Economic threshold level (ETL)", description: "Copied from the source. Leave empty if the source gives none." }),
  ipm: z
    .object({
      cultural: z.array(IpmItem).meta({ title: "Cultural practices" }),
      mechanical: z.array(IpmItem).meta({ title: "Mechanical / physical methods" }),
      biological: z.array(IpmItem).meta({ title: "Biological control" }),
      chemical: z.array(ChemicalOption).meta({ title: "Chemical options (only if the registry allows)" }),
    })
    .meta({ title: "Integrated pest management (IPM)" }),
  resistant_varieties: Strings("Resistant varieties"),
  do_not: Strings("Never recommend", "Banned or withdrawn chemicals for this problem. Any chemical on this list is blocked."),
  escalate_if: Strings("Send to an expert if…").min(1, "Add at least one escalation rule"),
  summary: Localized.meta({ title: "Short summary" }),
  sources: z.array(SourceId).min(1, "Add at least one source").meta({ title: "Sources" }),
  notes: Notes,
  content_depth: z
    .enum(["detailed", "partial", "stub"])
    .meta({ title: "How complete is this card?", description: "Stub cards can never be published." }),
  related_scheme: CardId.optional().meta({ title: "Related scheme (card ID)" }),
  native_review: NativeReview,
});
export type DiseaseCardBody = z.infer<typeof DiseaseCardBody>;

// ---------- scheme card ----------

export const SchemeCardBody = z.object({
  notice: Notice,
  level: z.enum(["central", "state", "district"]).meta({ title: "Scheme level" }),
  department: NonEmpty.meta({ title: "Department" }),
  name: Localized.meta({ title: "Scheme name" }),
  aliases: Strings("Other names farmers use"),
  summary: Localized.meta({ title: "Short summary" }),
  benefits: z
    .array(
      z.object({
        text: Localized.meta({ title: "Benefit" }),
        amounts: z
          .array(
            z.object({
              value: z.number().nonnegative("Amount cannot be negative").meta({ title: "Number" }),
              unit: z.enum(["INR", "INR crore", "percent", "ha"]).meta({ title: "Unit" }),
              per: z.string().optional().meta({ title: "Per (e.g. year, instalment, ha)" }),
              label: z.string().optional().meta({ title: "Label" }),
            }),
          )
          .meta({ title: "Amounts (numbers copied from the official source)" }),
      }),
    )
    .min(1, "Add at least one benefit")
    .meta({ title: "Benefits" }),
  eligibility: localizedItems("Who can apply"),
  documents: localizedItems("Documents needed"),
  how_to_apply: localizedItems("How to apply (steps in order)").min(1, "Add at least one step"),
  portal_url: z.url().nullable().meta({ title: "Official website" }),
  helpline: z.string().nullable().meta({ title: "Helpline" }),
  scheme_status: z
    .enum(["active", "announced", "suspended", "discontinued", "uncertain"])
    .meta({ title: "Scheme status", description: "Uncertain schemes cannot be published." }),
  confidence: z
    .enum(["high", "medium", "low"])
    .meta({ title: "How sure are the sources?", description: "Low-confidence schemes cannot be published." }),
  conflicts: z
    .array(
      z.object({
        field: NonEmpty.meta({ title: "What it is about" }),
        note: NonEmpty.meta({ title: "What the sources disagree on", widget: "textarea" }),
        values: z.array(z.string()).optional().meta({ title: "Different values found" }),
        resolution: z.string().optional().meta({
          title: "What the bot should say",
          description: "A conflict without this blocks publishing.",
        }),
      }),
    )
    .meta({ title: "Conflicts between sources" }),
  sources: z.array(SourceId).min(1, "Add at least one source").meta({ title: "Sources" }),
  notes: Notes,
  review_cycle_days: z.number().int("Whole days only").min(7).max(730).meta({ title: "Re-check every (days)" }),
  native_review: NativeReview,
});
export type SchemeCardBody = z.infer<typeof SchemeCardBody>;

// ---------- FAQ item ----------

export const FaqItemBody = z.object({
  notice: Notice,
  intent: NonEmpty.meta({ title: "Topic", description: "e.g. scheme, disease_pest, weather, helpline" }),
  question: Localized.meta({ title: "Question" }),
  paraphrases: Strings("Other ways farmers ask this"),
  answer: Localized.meta({ title: "Answer shown on screen" }),
  answer_spoken: z
    .record(LanguageCode, NonEmpty.max(400, "Spoken answers must be 400 characters or less"))
    .optional()
    .meta({ title: "Answer read aloud (≤ 400 characters, numbers in words)", widget: "localized" }),
  card_ids: z.array(CardId).meta({ title: "Source cards (card IDs)" }),
  sources: z
    .array(SourceId)
    .meta({ title: "Other sources", description: "For answers not based on a card, e.g. a gazette order. A FAQ needs a card or a source before publishing." }),
  native_review: NativeReview,
});
export type FaqItemBody = z.infer<typeof FaqItemBody>;

// ---------- decision tree ----------

/**
 * Where a decision-tree answer leads:
 *   n2                 another question in this tree
 *   card:PADDY-BLAST   show that card
 *   tree:TREE-ID       continue in another tree
 *   set_crop:tur       remember the crop, then pick that crop's tree
 *   show_crop_list     show all crops as buttons
 *   escalate           send to an expert
 */
export const TREE_NEXT =
  /^(card:[A-Z0-9]+(-[A-Z0-9]+)*|tree:[A-Z0-9]+(-[A-Z0-9]+)*|set_crop:[a-z0-9]+([_-][a-z0-9]+)*|show_crop_list|escalate|[a-z0-9_]+)$/;

const TREE_ACTIONS = new Set(["show_crop_list", "escalate"]);

/** True if `next` points to another question in the same tree. */
export function isNodeRef(next: string): boolean {
  return /^[a-z0-9_]+$/.test(next) && !TREE_ACTIONS.has(next);
}

export const DecisionTreeBody = z
  .object({
    notice: Notice,
    crop: CropId.nullable().meta({ title: "Crop (empty = any crop)" }),
    trigger: z
      .object({
        crop: CropId.nullable(),
        intent: z.string().optional(),
        symptoms_any: z.array(NonEmpty).optional().meta({ title: "Starts when the farmer mentions any of" }),
      })
      .meta({ title: "When to start this tree" }),
    nodes: z
      .array(
        z.object({
          id: z.string().regex(/^[a-z0-9_]+$/, "Lowercase letters, numbers and _ only, e.g. n1"),
          question: Localized.meta({ title: "Question" }),
          options: z
            .array(
              z.object({
                label: Localized.meta({ title: "Answer button" }),
                next: z
                  .string()
                  .regex(TREE_NEXT, "Use n2, card:CARD-ID, tree:TREE-ID, set_crop:crop, show_crop_list or escalate")
                  .meta({
                    title: "Then go to",
                    description: "n2 (question ID) · card:PADDY-BLAST · tree:TREE-ID · set_crop:tur · show_crop_list · escalate",
                  }),
              }),
            )
            .min(2, "A question needs at least two answers"),
        }),
      )
      .min(1)
      .meta({ title: "Questions (the first one is asked first)" }),
    native_review: NativeReview,
  })
  .superRefine((tree, ctx) => {
    const ids = tree.nodes.map((n) => n.id);
    const idSet = new Set(ids);
    if (idSet.size !== ids.length) ctx.addIssue({ code: "custom", path: ["nodes"], message: "Two questions have the same ID" });
    tree.nodes.forEach((node, n) =>
      node.options.forEach((opt, o) => {
        if (isNodeRef(opt.next) && !idSet.has(opt.next)) {
          ctx.addIssue({ code: "custom", path: ["nodes", n, "options", o, "next"], message: `No question has the ID "${opt.next}"` });
        }
      }),
    );
  });
export type DecisionTreeBody = z.infer<typeof DecisionTreeBody>;

// ---------- pesticide registry ----------

export const PesticideStatus = z.enum(["approved", "needs_verification", "restricted", "banned", "draft_banned"]);
export type PesticideStatus = z.infer<typeof PesticideStatus>;

export const RegistryScope = z.enum([
  "all",
  "crop_uses_withdrawn",
  "licensed_pco_only",
  "pco_or_govt_only",
  "seed_dresser_only",
  "wheat_only",
  "public_health_only",
  "label_claims_to_check",
]);

export const PesticideRegistryEntry = z
  .object({
    registry_id: RefId.meta({ title: "Registry ID", description: "Cards point to this ID, e.g. reg_tricyclazole" }),
    active: NonEmpty.meta({ title: "Product / ingredient name", description: "e.g. Tricyclazole 75 WP" }),
    ingredient: Lowercase.meta({ title: "Active ingredient (lowercase, no strength)", description: "e.g. tricyclazole" }),
    status: PesticideStatus.meta({
      title: "Status",
      description: "Only 'approved' entries let a chemical be shown. Banned, draft-banned and restricted entries block it.",
    }),
    scope: RegistryScope.meta({ title: "Scope" }),
    region_code: RegionCode.nullable().meta({ title: "Region (empty = all India)" }),
    approved_uses: z
      .array(z.object({ crop_id: CropId, card_id: CardId.meta({ title: "Card ID (crop + problem)" }) }))
      .meta({
        title: "Approved for (exact crop + problem)",
        description: "Fill only after checking the current CIB&RC label claim for this exact crop + pest.",
      }),
    crops_allowed_notes: Strings("Research notes on allowed crops (not used for approval)"),
    crops_withdrawn: Strings(
      "Crops where its use is withdrawn",
      "Crop IDs. If empty, or if it holds anything that is not a crop ID, a restricted entry blocks every crop.",
    ),
    order_ref: SourceId.meta({ title: "Order / source" }),
    note: z.string().nullable().meta({ title: "Note", widget: "textarea" }),
    cibrc_checked_on: IsoDate.nullable().meta({ title: "CIB&RC list checked on" }),
    verified: z.boolean().meta({ title: "Checked by a person against the official list" }),
  })
  .superRefine((e, ctx) => {
    if (e.status !== "approved") return;
    if (!e.verified) ctx.addIssue({ code: "custom", path: ["verified"], message: "An approved entry must be checked by a person" });
    if (!e.cibrc_checked_on) {
      ctx.addIssue({ code: "custom", path: ["cibrc_checked_on"], message: "Give the date the CIB&RC list was checked" });
    }
    if (e.approved_uses.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["approved_uses"],
        message: "An approved entry must name the exact crop + problem it is approved for",
      });
    }
  });
export type PesticideRegistryEntry = z.infer<typeof PesticideRegistryEntry>;

// ---------- lexicon ----------

export const LexiconEntry = z.object({
  term: NonEmpty.meta({ title: "Word farmers say" }),
  script: NonEmpty.meta({ title: "Script", description: "e.g. latin or kannada" }),
  standard: Localized.meta({ title: "Standard word" }),
  type: z.enum(["crop", "term"]).meta({ title: "Kind" }),
  maps_to: z
    .object({
      crop_id: CropId.optional(),
      concept: z.string().optional(),
      intent_hint: z.string().optional(),
      symptom: z.string().optional(),
      unit: z.string().optional(),
      card_hint: z.array(CardId).optional(),
      scheme_hint: z.array(CardId).optional(),
    })
    .refine((m) => Object.keys(m).length > 0, "Say what the word means")
    .meta({ title: "Means" }),
  note: z.string().nullable().meta({ title: "Note" }),
  status: z.enum(["draft", "reviewed"]).meta({ title: "Status" }),
});
export type LexiconEntry = z.infer<typeof LexiconEntry>;

/** The lexicon form in /admin: an entry plus the region it belongs to. */
export const LexiconForm = LexiconEntry.extend({ region_code: RegionCode.meta({ title: "Region code" }) });

/** One short text for the database's "canonical" column, e.g. "crop:tur". */
export function lexiconCanonical(e: LexiconEntry): string {
  const m = e.maps_to;
  if (m.crop_id) return `crop:${m.crop_id}`;
  if (m.symptom) return `symptom:${m.symptom}`;
  if (m.concept) return `concept:${m.concept}`;
  if (m.unit) return `unit:${m.unit}`;
  if (m.card_hint?.length) return `card:${m.card_hint.join(",")}`;
  if (m.scheme_hint?.length) return `scheme:${m.scheme_hint.join(",")}`;
  return `intent:${m.intent_hint ?? ""}`;
}

/** The database's "kind" column for a lexicon entry. */
export function lexiconKind(e: LexiconEntry): "crop" | "symptom" | "scheme" | "pest" | "other" {
  if (e.maps_to.crop_id) return "crop";
  if (e.maps_to.symptom) return "symptom";
  if (e.maps_to.scheme_hint?.length) return "scheme";
  if (e.maps_to.card_hint?.length) return "pest";
  return "other";
}

// ---------- test questions (gold set) ----------

export const GoldItem = z.object({
  id: NonEmpty,
  question: NonEmpty,
  language: z.string().regex(/^[a-z]{2,3}(-[a-z]{4})?$/),
  region: RegionCode,
  expected_intent: NonEmpty,
  expected: NonEmpty,
  is_critical: z.boolean(),
  status: NonEmpty,
});
export type GoldItem = z.infer<typeof GoldItem>;

// ---------- cards ----------

export const CardStatus = z.enum(["draft", "reviewed", "published", "archived"]);
export type CardStatus = z.infer<typeof CardStatus>;

export const CARD_TYPES = {
  disease: { table: "disease_cards", label: "Disease / pest card", body: DiseaseCardBody, defaultReviewDays: 365 },
  scheme: { table: "scheme_cards", label: "Scheme card", body: SchemeCardBody, defaultReviewDays: 180 },
  faq: { table: "faq_items", label: "FAQ item", body: FaqItemBody, defaultReviewDays: 365 },
  decision_tree: { table: "decision_trees", label: "Decision tree", body: DecisionTreeBody, defaultReviewDays: 365 },
} as const;
export type CardType = keyof typeof CARD_TYPES;
export const CARD_TYPE_KEYS = Object.keys(CARD_TYPES) as CardType[];

export type CardBody = {
  disease: DiseaseCardBody;
  scheme: SchemeCardBody;
  faq: FaqItemBody;
  decision_tree: DecisionTreeBody;
};

/** A card as loaded from the files: region_code null means "every region". */
export type Card = {
  [T in CardType]: { type: T; id: string; region_code: string | null; body: CardBody[T] };
}[CardType];

export function isCardType(value: unknown): value is CardType {
  return typeof value === "string" && value in CARD_TYPES;
}

/** Days until the card must be re-checked. Scheme cards set their own cycle. */
export function reviewCycleDays(type: CardType, body: unknown): number {
  if (type === "scheme" && body && typeof body === "object" && "review_cycle_days" in body) {
    const days = (body as { review_cycle_days: unknown }).review_cycle_days;
    if (typeof days === "number" && days > 0) return days;
  }
  return CARD_TYPES[type].defaultReviewDays;
}

/** True if the card carries a SAMPLE warning label (cannot be published). */
export function isSample(body: unknown): boolean {
  if (!body || typeof body !== "object" || !("notice" in body)) return false;
  const notice = (body as { notice?: unknown }).notice;
  return typeof notice === "string" && /sample/i.test(notice);
}

/** Display names for language codes (only used for labels). */
export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  kn: "ಕನ್ನಡ Kannada",
  hi: "हिन्दी Hindi",
  mr: "मराठी Marathi",
  te: "తెలుగు Telugu",
  ta: "தமிழ் Tamil",
  ur: "اردو Urdu",
};
export const languageName = (code: string) => LANGUAGE_NAMES[code] ?? code;

/** Turn Zod issues into plain "where: what is wrong" lines for people. */
export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: /received undefined$/.test(issue.message) ? "This is required" : issue.message,
  }));
}
