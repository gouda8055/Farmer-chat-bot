/**
 * The shape of every piece of content, written once with Zod.
 * Used by: the seed script (checks JSON files), the admin editor (builds the
 * form and shows errors) and later the answer ladder.
 *
 * `.meta({ title, description, widget })` gives the admin form its labels.
 * widget: "localized"      -> one text box per region language
 *         "localized-list" -> a list of words per region language
 *         "textarea"       -> a bigger text box
 */
import { z } from "zod";

// ---------- small building blocks ----------

export const LanguageCode = z
  .string()
  .regex(/^[a-z]{2,3}$/, "Use a 2–3 letter language code, e.g. en or kn")
  .meta({ title: "Language code" });

export const Slug = z
  .string()
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "Use lowercase English letters, numbers and dashes only, e.g. rice-blast",
  )
  .meta({ title: "ID (slug)" });

export const IsoDate = z.iso
  .date({ error: "Use a date like 2026-12-31" })
  .meta({ title: "Date" });

const NonEmpty = z.string().trim().min(1, "This cannot be empty");

/** Text in several languages: { "en": "...", "kn": "..." } */
export const Localized = z
  .record(LanguageCode, NonEmpty)
  .refine((v) => Object.keys(v).length > 0, "Add text in at least one language")
  .meta({ widget: "localized" });

/** Lists of words per language: { "en": ["a", "b"], "kn": ["..."] } */
export const LocalizedList = z
  .record(LanguageCode, z.array(NonEmpty))
  .meta({ widget: "localized-list" });

export const Source = z
  .object({
    title: NonEmpty.meta({ title: "Source title" }),
    url: z.url("Must be a full web address starting with https://").optional().meta({ title: "Web address" }),
    page: z.string().optional().meta({ title: "Page / section" }),
  })
  .meta({ title: "Source" });

const Sources = z
  .array(Source)
  .min(1, "Add at least one source")
  .meta({ title: "Sources", description: "Where every fact on this card comes from." });

const Notice = z
  .string()
  .optional()
  .meta({
    title: "Warning label",
    description:
      'For example "SAMPLE — NOT VERIFIED". A card whose label contains SAMPLE can never be published.',
  });

const localizedItems = (title: string, description?: string) =>
  z.array(Localized).meta({ title, description });

// ---------- region pack ----------

export const RegionPack = z
  .object({
    code: z.string().regex(/^[a-z]{2,3}$/, "Region code: 2–3 lowercase letters, e.g. ka"),
    notice: Notice,
    name: Localized.meta({ title: "Region name" }),
    languages: z
      .array(
        z.object({
          code: LanguageCode,
          name: NonEmpty.meta({ title: "Language name (in that language)" }),
          default_voice: NonEmpty.meta({ title: "Default text-to-speech voice" }),
        }),
      )
      .min(1, "A region needs at least one language"),
    helplines: z
      .array(
        z.object({
          id: Slug,
          name: Localized,
          number: z.string().regex(/^[0-9 +-]{3,20}$/, "Phone number: digits, spaces, + and - only"),
          hours: z.string().optional(),
        }),
      )
      .min(1, "Add at least one helpline"),
    districts: z.array(z.object({ slug: Slug, names: Localized })).min(1),
    mandis: z.array(
      z.object({
        slug: Slug,
        names: Localized,
        district_slug: Slug,
        agmarknet_name: z.string().optional().meta({ title: "Market name used by data.gov.in" }),
      }),
    ),
    weather_source: z.object({
      provider: z.enum(["open-meteo", "imd", "other"]),
      notes: z.string().optional(),
    }),
  })
  .superRefine((pack, ctx) => {
    const langs = pack.languages.map((l) => l.code);
    if (new Set(langs).size !== langs.length) {
      ctx.addIssue({ code: "custom", path: ["languages"], message: "A language is listed twice" });
    }
    const districts = new Set(pack.districts.map((d) => d.slug));
    pack.mandis.forEach((m, i) => {
      if (!districts.has(m.district_slug)) {
        ctx.addIssue({
          code: "custom",
          path: ["mandis", i, "district_slug"],
          message: `District "${m.district_slug}" is not in this region's district list`,
        });
      }
    });
  });
export type RegionPack = z.infer<typeof RegionPack>;

// ---------- disease / pest card ----------

export const ChemicalOption = z
  .object({
    active_ingredient: z
      .string()
      .trim()
      .min(1)
      .refine((s) => s === s.toLowerCase(), "Write the active ingredient in lowercase")
      .meta({ title: "Active ingredient" }),
    formulation: z.string().optional().meta({ title: "Formulation (e.g. 75 WP)" }),
    dose_text: NonEmpty.meta({
      title: "Dose (copied word-for-word from the source)",
      description: "Never type a dose from memory. Copy it exactly from the label or official source.",
      widget: "textarea",
    }),
    registry_ref: Slug.meta({
      title: "Pesticide registry entry",
      description: "The ref of the registry row that approves this ingredient for this exact crop + pest.",
    }),
  })
  .meta({ title: "Chemical option" });

export const DiseaseCardBody = z
  .object({
    notice: Notice,
    crop: z
      .object({
        slug: Slug,
        names: Localized.meta({ title: "Crop name" }),
        aliases: LocalizedList.meta({ title: "Other names farmers use for the crop" }),
      })
      .meta({ title: "Crop" }),
    pest_slug: Slug.meta({
      title: "Pest / disease ID",
      description: "Standard ID used to match the pesticide registry, e.g. rice-blast",
    }),
    problem_type: z
      .enum(["disease", "insect_pest", "nematode", "weed", "nutrient_deficiency", "physiological", "other"])
      .meta({ title: "Type of problem" }),
    names: Localized.meta({ title: "Problem name" }),
    local_names: LocalizedList.meta({ title: "Local names" }),
    cause: Localized.meta({ title: "Cause", widget: "localized" }),
    symptoms: localizedItems("Symptoms").min(1, "Add at least one symptom"),
    lookalikes: z
      .array(
        z.object({
          name: Localized.meta({ title: "Looks like" }),
          how_to_tell_apart: Localized.meta({ title: "How to tell them apart" }),
          card_slug: Slug.optional().meta({ title: "Card ID of the lookalike (if any)" }),
        }),
      )
      .meta({ title: "Lookalike problems" }),
    decision_questions: z
      .array(
        z.object({
          id: Slug,
          question: Localized.meta({ title: "Question to ask the farmer" }),
          if_yes: Localized.meta({ title: "If yes" }),
          if_no: Localized.meta({ title: "If no" }),
        }),
      )
      .meta({ title: "Questions to confirm the problem" }),
    etl: Localized.nullable().meta({
      title: "Economic threshold level (ETL)",
      description: "Copied from the source. Leave empty if the source gives none.",
    }),
    ipm: z
      .object({
        cultural: localizedItems("Cultural practices"),
        mechanical: localizedItems("Mechanical / physical methods"),
        biological: localizedItems("Biological control"),
        chemical: z.array(ChemicalOption).meta({ title: "Chemical options (only if registry allows)" }),
      })
      .meta({ title: "Integrated pest management (IPM)" }),
    do_not: localizedItems("Do NOT do"),
    escalate_if: localizedItems("Send to an expert if…").min(1, "Add at least one escalation rule"),
    sources: Sources,
  })
  .superRefine((card, ctx) => {
    const ids = card.decision_questions.map((q) => q.id);
    if (new Set(ids).size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["decision_questions"], message: "Two questions have the same ID" });
    }
  });
export type DiseaseCardBody = z.infer<typeof DiseaseCardBody>;

// ---------- scheme card ----------

export const SchemeCardBody = z.object({
  notice: Notice,
  level: z.enum(["central", "state", "district"]).meta({ title: "Scheme level" }),
  department: Localized.meta({ title: "Department" }),
  names: Localized.meta({ title: "Scheme name" }),
  summary: Localized.meta({ title: "One-line summary", widget: "localized" }),
  benefits: z
    .array(
      z.object({
        description: Localized.meta({ title: "Benefit" }),
        amount: z.number().nonnegative("Amount cannot be negative").nullable().meta({ title: "Amount (number only)" }),
        unit: z.enum(["rupees", "percent"]).meta({ title: "Unit" }),
        period: z
          .enum(["one_time", "per_year", "per_installment", "per_season", "per_acre", "per_hectare"])
          .meta({ title: "Per" }),
      }),
    )
    .min(1, "Add at least one benefit")
    .meta({ title: "Benefits" }),
  eligibility: localizedItems("Who can apply").min(1, "Add at least one eligibility rule"),
  documents: localizedItems("Documents needed"),
  how_to_apply: localizedItems("How to apply (steps in order)").min(1, "Add at least one step"),
  portal: z.object({ name: NonEmpty, url: z.url() }).nullable().meta({ title: "Official portal" }),
  helpline: z
    .object({ number: z.string().regex(/^[0-9 +-]{3,20}$/, "Digits, spaces, + and - only"), hours: z.string().optional() })
    .nullable()
    .meta({ title: "Helpline" }),
  scheme_status: z
    .enum(["active", "announced", "suspended", "discontinued", "uncertain"])
    .meta({ title: "Scheme status" }),
  conflicts: z
    .array(
      z.object({
        description: Localized.meta({ title: "What the sources disagree on" }),
        source_titles: z.array(NonEmpty).meta({ title: "Which sources" }),
      }),
    )
    .meta({ title: "Conflicts between sources" }),
  sources: Sources,
  review_cycle_days: z
    .number()
    .int("Whole days only")
    .min(7)
    .max(730)
    .meta({ title: "Re-check every (days)" }),
});
export type SchemeCardBody = z.infer<typeof SchemeCardBody>;

// ---------- FAQ item ----------

export const CardRef = z.object({
  card_type: z.enum(["disease", "scheme"]),
  slug: Slug,
});

export const FaqItemBody = z.object({
  notice: Notice,
  questions: LocalizedList.meta({ title: "Ways farmers ask this question" }),
  answer_display: Localized.meta({ title: "Answer shown on screen", widget: "localized" }),
  answer_spoken: z
    .record(LanguageCode, NonEmpty.max(400, "Spoken answers must be 400 characters or less"))
    .refine((v) => Object.keys(v).length > 0, "Add text in at least one language")
    .meta({ title: "Answer read aloud (≤ 400 characters, numbers in words)", widget: "localized" }),
  card_refs: z.array(CardRef).min(1, "Link at least one source card").meta({ title: "Source cards" }),
  tags: z.array(Slug).meta({ title: "Tags" }),
});
export type FaqItemBody = z.infer<typeof FaqItemBody>;

// ---------- decision tree ----------

export const DecisionTreeBody = z
  .object({
    notice: Notice,
    title: Localized.meta({ title: "Title" }),
    crop_slug: Slug.nullable().meta({ title: "Crop ID (empty = any crop)" }),
    start_node: Slug.meta({ title: "First question ID" }),
    nodes: z
      .array(
        z.object({
          id: Slug,
          question: Localized.meta({ title: "Question" }),
          options: z
            .array(
              z.object({
                label: Localized.meta({ title: "Answer button" }),
                next: Slug.optional().meta({ title: "Go to question ID" }),
                result: CardRef.optional().meta({ title: "Show this card" }),
                escalate: z.boolean().optional().meta({ title: "Send to an expert" }),
              }),
            )
            .min(2, "A question needs at least two answers"),
        }),
      )
      .min(1)
      .meta({ title: "Questions" }),
  })
  .superRefine((tree, ctx) => {
    const ids = tree.nodes.map((n) => n.id);
    const idSet = new Set(ids);
    if (idSet.size !== ids.length) {
      ctx.addIssue({ code: "custom", path: ["nodes"], message: "Two questions have the same ID" });
    }
    if (!idSet.has(tree.start_node)) {
      ctx.addIssue({ code: "custom", path: ["start_node"], message: `No question has the ID "${tree.start_node}"` });
    }
    tree.nodes.forEach((node, n) =>
      node.options.forEach((opt, o) => {
        const chosen = [opt.next !== undefined, opt.result !== undefined, opt.escalate === true].filter(Boolean).length;
        if (chosen !== 1) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", n, "options", o],
            message: "Each answer must do exactly one thing: go to a question, show a card, or send to an expert",
          });
        }
        if (opt.next !== undefined && !idSet.has(opt.next)) {
          ctx.addIssue({
            code: "custom",
            path: ["nodes", n, "options", o, "next"],
            message: `No question has the ID "${opt.next}"`,
          });
        }
      }),
    );
  });
export type DecisionTreeBody = z.infer<typeof DecisionTreeBody>;

// ---------- pesticide registry & lexicon ----------

export const PesticideStatus = z.enum(["approved", "restricted", "banned", "draft_banned"]);

export const PesticideRegistryEntry = z
  .object({
    ref: Slug.meta({ title: "Reference ID", description: "Cards point to this ID." }),
    active_ingredient: z
      .string()
      .trim()
      .min(1)
      .refine((s) => s === s.toLowerCase(), "Write the active ingredient in lowercase"),
    crop_slug: Slug.nullable(),
    pest_slug: Slug.nullable(),
    status: PesticideStatus,
    formulation: z.string().optional(),
    region_code: z.string().regex(/^[a-z]{2,3}$/).nullable().meta({ title: "Region (empty = all India)" }),
    source: Source,
    last_verified: IsoDate,
    notes: z.string().optional(),
  })
  .refine((e) => e.status !== "approved" || (e.crop_slug !== null && e.pest_slug !== null), {
    message: "An approved entry must name the exact crop and pest",
    path: ["crop_slug"],
  });
export type PesticideRegistryEntry = z.infer<typeof PesticideRegistryEntry>;

export const LexiconEntry = z.object({
  region_code: z.string().regex(/^[a-z]{2,3}$/),
  language: LanguageCode,
  term: NonEmpty.meta({ title: "Word farmers say" }),
  canonical: Slug.meta({ title: "Standard ID it means" }),
  kind: z.enum(["crop", "pest", "disease", "symptom", "scheme", "place", "other"]),
  notes: z.string().optional(),
});
export type LexiconEntry = z.infer<typeof LexiconEntry>;

// ---------- card files (content/regions/<code>/cards/...) ----------

export const CardStatus = z.enum(["draft", "reviewed", "published", "archived"]);
export type CardStatus = z.infer<typeof CardStatus>;

const envelope = {
  slug: Slug,
  region_code: z.string().regex(/^[a-z]{2,3}$/),
  status: CardStatus.default("draft"),
  reviewer: z.string().nullable().default(null),
  last_verified: IsoDate.nullable().default(null),
};

export const DiseaseCard = z.object({ type: z.literal("disease"), ...envelope, body: DiseaseCardBody });
export const SchemeCard = z.object({ type: z.literal("scheme"), ...envelope, body: SchemeCardBody });
export const FaqItem = z.object({ type: z.literal("faq"), ...envelope, body: FaqItemBody });
export const DecisionTree = z.object({ type: z.literal("decision_tree"), ...envelope, body: DecisionTreeBody });

export const CardFile = z.discriminatedUnion("type", [DiseaseCard, SchemeCard, FaqItem, DecisionTree]);
export type CardFile = z.infer<typeof CardFile>;

export const CARD_TYPES = {
  disease: { table: "disease_cards", label: "Disease / pest card", body: DiseaseCardBody, defaultReviewDays: 365 },
  scheme: { table: "scheme_cards", label: "Scheme card", body: SchemeCardBody, defaultReviewDays: 180 },
  faq: { table: "faq_items", label: "FAQ item", body: FaqItemBody, defaultReviewDays: 365 },
  decision_tree: { table: "decision_trees", label: "Decision tree", body: DecisionTreeBody, defaultReviewDays: 365 },
} as const;
export type CardType = keyof typeof CARD_TYPES;
export const CARD_TYPE_KEYS = Object.keys(CARD_TYPES) as CardType[];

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

/** Turn Zod issues into plain "where: what is wrong" lines for people. */
export function formatIssues(error: z.ZodError): { path: string; message: string }[] {
  return error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: /received undefined$/.test(issue.message) ? "This is required" : issue.message,
  }));
}
