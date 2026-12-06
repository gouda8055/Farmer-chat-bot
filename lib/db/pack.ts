/**
 * Turns the research files (content/ layout, see content/README.md) into the
 * app's shapes (lib/db/schemas.ts). Pure functions: no files, no database.
 *
 * The research layout writes languages in a few ways, for example
 *   { "en": "...", "kn": "..." }      -> kept as is
 *   "q_en": "...", "q_kn": "..."      -> question: { en, kn }
 *   "English only text"               -> { en: "English only text" }
 *   "kn_status": "draft_needs_native_review" -> native_review: [{ language: "kn", status: "needs_native_review" }]
 * Unknown fields are reported as errors, so nothing in a file is silently dropped.
 */
import { ingredientOf } from "@/lib/ladder/pesticide-check";

export type Problem = { file: string; path: string; message: string };

export type Ctx = { file: string; errors: Problem[]; warnings: Problem[] };

type Obj = Record<string, unknown>;
type Allowed = (string | RegExp)[];

const LANG = /^[a-z]{2,3}$/;
const LANG_STATUS = /^[a-z]{2,3}_status$/;
/** Workflow fields in the research files. The app keeps these in the database instead. */
const WORKFLOW = ["version", "reviewer", "last_verified", "next_review_due", LANG_STATUS];

const join = (path: string, key: string | number) => (path ? `${path}.${key}` : String(key));

/** Reads an object, reporting any field we don't know about. */
export function fields(ctx: Ctx, value: unknown, path: string, allowed: Allowed): Obj {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    ctx.errors.push({ file: ctx.file, path, message: "Must be an object { … }" });
    return {};
  }
  for (const key of Object.keys(value)) {
    if (!allowed.some((a) => (typeof a === "string" ? a === key : a.test(key)))) {
      ctx.errors.push({
        file: ctx.file,
        path: join(path, key),
        message: `Unknown field "${key}". The app does not use it yet, so it was not imported. Ask for the import to be updated.`,
      });
    }
  }
  return value as Obj;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** { en, kn, …other fields } -> { en, kn } */
export function loc(o: Obj, notLanguages: string[] = []): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(o)) if (LANG.test(k) && !notLanguages.includes(k) && typeof v === "string") out[k] = v;
  return out;
}

/** { q_en, q_kn } -> { en, kn } */
export function locSuffix(o: Obj, prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = new RegExp(`^${prefix}_([a-z]{2,3})$`);
  for (const [k, v] of Object.entries(o)) {
    const m = re.exec(k);
    if (m && typeof v === "string") out[m[1]] = v;
  }
  return out;
}

const suffixed = (prefix: string) => new RegExp(`^${prefix}_[a-z]{2,3}$`);

/** An English-only string becomes { en: "…" } so missing languages are flagged. */
const english = (v: unknown) => (typeof v === "string" ? { en: v } : v);

/** kn_status: "draft_needs_native_review" -> [{ language: "kn", status: "needs_native_review" }] */
export function nativeReview(o: Obj) {
  return Object.entries(o)
    .filter(([k]) => LANG_STATUS.test(k))
    .map(([k, v]) => ({
      language: k.slice(0, -"_status".length),
      status: typeof v === "string" && /^(native_)?reviewed$/.test(v) ? ("reviewed" as const) : ("needs_native_review" as const),
    }));
}

function workflowWarnings(ctx: Ctx, o: Obj, statusKey: string) {
  const status = o[statusKey];
  if (status !== undefined && status !== "draft") {
    ctx.warnings.push({
      file: ctx.file,
      path: statusKey,
      message: `Says "${String(status)}", but files are always imported as drafts. Review and publish in /admin.`,
    });
  }
  for (const key of ["reviewer", "last_verified"]) {
    if (o[key] !== undefined && o[key] !== null) {
      ctx.warnings.push({ file: ctx.file, path: key, message: "Ignored: reviewer and dates are set in /admin when a person reviews the card." });
    }
  }
}

/** ["*"] -> null (every region); ["ka"] -> "ka". */
export function regionOf(ctx: Ctx, value: unknown, path = "region_codes"): string | null {
  const codes = list(value);
  if (codes.length === 1 && codes[0] === "*") return null;
  if (codes.length === 1 && typeof codes[0] === "string" && LANG.test(codes[0])) return codes[0];
  ctx.errors.push({ file: ctx.file, path, message: 'Use ["*"] for every region, or exactly one region code like ["ka"]' });
  return null;
}

const optional = (key: string, v: unknown) => (v === undefined || v === null ? {} : { [key]: v });

// ---------- cards ----------

export function diseaseFromPack(ctx: Ctx, raw: unknown) {
  const r = fields(ctx, raw, "", [
    "card_id", "type", "region_codes", "crop", "name", "cause", "seasons", "symptoms", "lookalikes",
    "decision_questions", "etl", "ipm", "resistant_varieties", "do_not", "escalate_if", "summary", "sources",
    "notes", "content_depth", "related_scheme", "notice", "status", ...WORKFLOW,
  ]);
  workflowWarnings(ctx, r, "status");
  const crop = fields(ctx, r.crop, "crop", ["id", "aliases", LANG]);
  const name = fields(ctx, r.name, "name", ["scientific", "local_names", LANG]);
  const cause = fields(ctx, r.cause, "cause", ["type", LANG]);
  const ipm = fields(ctx, r.ipm, "ipm", ["cultural", "mechanical", "biological", "chemical"]);
  const practices = (key: string) =>
    list(ipm[key]).map((item, i) => {
      const p = fields(ctx, item, `ipm.${key}.${i}`, ["source_ref", "dose_text", "needs_pop_check", LANG]);
      return { text: loc(p), ...optional("dose_text", p.dose_text), source_ref: p.source_ref, ...optional("needs_pop_check", p.needs_pop_check) };
    });
  const etl =
    r.etl === null || r.etl === undefined
      ? null
      : (() => {
          const e = fields(ctx, r.etl, "etl", ["source_ref", suffixed("text")]);
          return { text: locSuffix(e, "text"), source_ref: e.source_ref };
        })();

  return {
    id: r.card_id,
    region_code: regionOf(ctx, r.region_codes),
    body: {
      ...optional("notice", r.notice),
      problem_type: r.type,
      crop: { id: crop.id, name: loc(crop, ["id"]), aliases: crop.aliases ?? [] },
      name: loc(name),
      scientific_name: name.scientific ?? null,
      local_names: name.local_names ?? [],
      cause: { type: cause.type, text: loc(cause) },
      seasons: r.seasons ?? [],
      symptoms: list(r.symptoms).map((s, i) => loc(fields(ctx, s, `symptoms.${i}`, [LANG]))),
      lookalikes: r.lookalikes ?? [],
      decision_questions: list(r.decision_questions).map((q, i) => {
        const d = fields(ctx, q, `decision_questions.${i}`, ["yes", "no", suffixed("q")]);
        return { question: locSuffix(d, "q"), yes: d.yes, no: d.no };
      }),
      etl,
      ipm: {
        cultural: practices("cultural"),
        mechanical: practices("mechanical"),
        biological: practices("biological"),
        chemical: list(ipm.chemical).map((item, i) => {
          const c = fields(ctx, item, `ipm.chemical.${i}`, [
            "active", "dose_text", "phi_text", "note", "source_ref", "registry_ref", "cibrc_label_verified", "pop_match_verified",
          ]);
          return {
            active: c.active,
            ingredient: typeof c.active === "string" ? ingredientOf(c.active) : c.active,
            dose_text: c.dose_text,
            ...optional("phi_text", c.phi_text),
            ...optional("note", c.note),
            source_ref: c.source_ref,
            registry_ref: c.registry_ref ?? null,
            cibrc_label_verified: c.cibrc_label_verified,
            pop_match_verified: c.pop_match_verified,
          };
        }),
      },
      resistant_varieties: r.resistant_varieties ?? [],
      do_not: r.do_not ?? [],
      escalate_if: r.escalate_if ?? [],
      summary: loc(fields(ctx, r.summary, "summary", [LANG])),
      sources: r.sources ?? [],
      notes: r.notes ?? null,
      content_depth: r.content_depth,
      ...optional("related_scheme", r.related_scheme),
      native_review: nativeReview(r),
    },
  };
}

export function schemeFromPack(ctx: Ctx, raw: unknown) {
  // In scheme files, "status" is the scheme's own status (active, announced…);
  // the workflow status is "status_workflow".
  const r = fields(ctx, raw, "", [
    "scheme_id", "level", "department", "region_codes", "name", "aliases", "summary", "benefits", "eligibility",
    "documents", "how_to_apply", "portal_url", "helpline", "status", "confidence", "conflicts", "sources", "notes",
    "review_cycle_days", "status_workflow", "notice", ...WORKFLOW,
  ]);
  workflowWarnings(ctx, r, "status_workflow");
  const how = fields(ctx, r.how_to_apply, "how_to_apply", ["steps"]);
  return {
    id: r.scheme_id,
    region_code: regionOf(ctx, r.region_codes),
    body: {
      ...optional("notice", r.notice),
      level: r.level,
      department: r.department,
      name: loc(fields(ctx, r.name, "name", [LANG])),
      aliases: r.aliases ?? [],
      summary: loc(fields(ctx, r.summary, "summary", [LANG])),
      benefits: list(r.benefits).map((item, i) => {
        const b = fields(ctx, item, `benefits.${i}`, ["amounts", LANG]);
        return {
          text: loc(b),
          amounts: list(b.amounts).map((a, j) => {
            const x = fields(ctx, a, `benefits.${i}.amounts.${j}`, ["value", "unit", "per", "label"]);
            return { value: x.value, unit: x.unit, ...optional("per", x.per), ...optional("label", x.label) };
          }),
        };
      }),
      eligibility: list(r.eligibility).map(english),
      documents: list(r.documents).map(english),
      how_to_apply: list(how.steps).map(english),
      portal_url: r.portal_url ?? null,
      helpline: r.helpline ?? null,
      scheme_status: r.status,
      confidence: r.confidence,
      conflicts: list(r.conflicts).map((item, i) => {
        const c = fields(ctx, item, `conflicts.${i}`, ["field", "note", "values", "resolution"]);
        // A conflict recorded only as two values gets a note, so reviewers see it.
        const note = c.note ?? (Array.isArray(c.values) ? `Sources give different values: ${c.values.join(" / ")}` : undefined);
        return { field: c.field, note, ...optional("values", c.values), ...optional("resolution", c.resolution) };
      }),
      sources: r.sources ?? [],
      notes: r.notes ?? null,
      review_cycle_days: r.review_cycle_days,
      native_review: nativeReview(r),
    },
  };
}

export function faqFromPack(ctx: Ctx, raw: unknown) {
  const r = fields(ctx, raw, "", [
    "faq_id", "intent", "region_codes", "question", "paraphrases", "answer", "answer_spoken", "card_ids", "sources", "status", "notice", ...WORKFLOW,
  ]);
  workflowWarnings(ctx, r, "status");
  return {
    id: r.faq_id,
    region_code: regionOf(ctx, r.region_codes),
    body: {
      ...optional("notice", r.notice),
      intent: r.intent,
      question: loc(fields(ctx, r.question, "question", [LANG])),
      paraphrases: r.paraphrases ?? [],
      answer: loc(fields(ctx, r.answer, "answer", [LANG])),
      ...(r.answer_spoken ? { answer_spoken: loc(fields(ctx, r.answer_spoken, "answer_spoken", [LANG])) } : {}),
      card_ids: r.card_ids ?? [],
      sources: r.sources ?? [],
      native_review: nativeReview(r),
    },
  };
}

export function treeFromPack(ctx: Ctx, raw: unknown, folderRegion: string) {
  const r = fields(ctx, raw, "", ["tree_id", "crop", "trigger", "nodes", "region_codes", "status", "notice", ...WORKFLOW]);
  workflowWarnings(ctx, r, "status");
  const trigger = fields(ctx, r.trigger, "trigger", ["crop", "intent", "symptoms_any"]);
  return {
    id: r.tree_id,
    // Trees use the region's buttons and wording, so they belong to the folder's region unless they say otherwise.
    region_code: r.region_codes === undefined ? folderRegion : regionOf(ctx, r.region_codes),
    body: {
      ...optional("notice", r.notice),
      crop: r.crop ?? null,
      trigger: { crop: trigger.crop ?? null, ...optional("intent", trigger.intent), ...optional("symptoms_any", trigger.symptoms_any) },
      nodes: list(r.nodes).map((item, i) => {
        const n = fields(ctx, item, `nodes.${i}`, ["id", "options", suffixed("q")]);
        return {
          id: n.id,
          question: locSuffix(n, "q"),
          options: list(n.options).map((o, j) => {
            const opt = fields(ctx, o, `nodes.${i}.options.${j}`, ["next", suffixed("label")]);
            return { label: locSuffix(opt, "label"), next: opt.next };
          }),
        };
      }),
      native_review: nativeReview(r),
    },
  };
}

// ---------- reference lists ----------

export function registryFromPack(ctx: Ctx, raw: unknown, i: number) {
  const r = fields(ctx, raw, String(i), [
    "registry_id", "active", "status", "scope", "crops_allowed", "crops_withdrawn", "approved_uses", "region_code",
    "order_ref", "note", "cibrc_checked_on", "verified",
  ]);
  return {
    registry_id: r.registry_id,
    active: r.active,
    ingredient: typeof r.active === "string" ? ingredientOf(r.active) : r.active,
    status: r.status === "draft_ban" ? "draft_banned" : r.status,
    scope: r.scope,
    region_code: r.region_code ?? null,
    approved_uses: r.approved_uses ?? [],
    crops_allowed_notes: r.crops_allowed ?? [],
    crops_withdrawn: r.crops_withdrawn ?? [],
    order_ref: r.order_ref,
    note: r.note ?? null,
    cibrc_checked_on: r.cibrc_checked_on ?? null,
    verified: r.verified,
  };
}

export function cropFromPack(ctx: Ctx, raw: unknown, i: number) {
  const r = fields(ctx, raw, String(i), ["id", "name", "aliases", "scientific", LANG_STATUS]);
  return {
    id: r.id,
    name: loc(fields(ctx, r.name, `${i}.name`, [LANG])),
    aliases: r.aliases ?? [],
    scientific: r.scientific ?? null,
    native_review: nativeReview(r),
  };
}

export function sourceFromPack(ctx: Ctx, raw: unknown, i: number) {
  const r = fields(ctx, raw, String(i), ["id", "title", "url", "type", "note"]);
  return { id: r.id, title: r.title, url: r.url, type: r.type, ...optional("note", r.note) };
}

export function lexiconFromPack(ctx: Ctx, raw: unknown, i: number) {
  const r = fields(ctx, raw, String(i), ["term", "type", "maps_to", "script", "region", "note", "status", suffixed("standard")]);
  return {
    region: r.region,
    entry: {
      term: r.term,
      script: r.script,
      standard: locSuffix(r, "standard"),
      type: r.type,
      maps_to: fields(ctx, r.maps_to, `${i}.maps_to`, ["crop_id", "concept", "intent_hint", "symptom", "unit", "card_hint", "scheme_hint"]),
      note: r.note ?? null,
      status: r.status,
    },
  };
}

export function regionFromPack(ctx: Ctx, raw: unknown) {
  const r = fields(ctx, raw, "", [
    "code", "name", "status", "languages", "helplines", "districts", "mandis", "price_source", "weather_source",
    "crops_priority", /^crop_calendar(_[a-z0-9_]+)?$/, "calendar_status", "agro_climatic_note", "disease_cards",
    "scheme_cards", "todo",
  ]);
  const mandis = fields(ctx, r.mandis, "mandis", ["note", "list"]);
  const weather = r.weather_source ? fields(ctx, r.weather_source, "weather_source", ["primary", "fallback", "source_ref"]) : null;
  const price = r.price_source ? fields(ctx, r.price_source, "price_source", ["source_ref", "resource_id", "state_filter"]) : null;
  const calendars: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) {
    if (!/^crop_calendar/.test(k)) continue;
    calendars[k.replace(/^crop_calendar_?/, "") || "main"] = list(v).map((item, i) => {
      const c = fields(ctx, item, `${k}.${i}`, ["period", LANG]);
      return { period: c.period, text: loc(c) };
    });
  }
  const notes: Record<string, string> = {};
  for (const k of ["disease_cards", "scheme_cards"]) if (typeof r[k] === "string") notes[k] = r[k] as string;
  return {
    code: r.code,
    name: loc(fields(ctx, r.name, "name", [LANG])),
    status: r.status,
    languages: list(r.languages).map((l, i) => {
      const x = fields(ctx, l, `languages.${i}`, ["code", "default", "tts_voice"]);
      return { code: x.code, default: x.default === true, tts_voice: x.tts_voice ?? null };
    }),
    helplines: list(r.helplines).map((h, i) => {
      const x = fields(ctx, h, `helplines.${i}`, ["number", "type", "toll_free", suffixed("name")]);
      return { name: locSuffix(x, "name"), number: x.number, type: x.type, toll_free: x.toll_free === true };
    }),
    districts: r.districts ?? [],
    mandis: { note: mandis.note ?? null, list: mandis.list ?? [] },
    price_source: price ? { source_ref: price.source_ref, resource_id: price.resource_id, state_filter: price.state_filter } : null,
    weather_source: weather ? { primary: weather.primary, fallback: weather.fallback ?? null, source_ref: weather.source_ref ?? null } : null,
    crops_priority: r.crops_priority ?? [],
    crop_calendars: calendars,
    calendar_status: r.calendar_status ?? null,
    agro_climatic_note: r.agro_climatic_note ?? null,
    content_notes: notes,
    todo: r.todo ?? [],
  };
}
