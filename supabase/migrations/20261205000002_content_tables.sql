-- 2) Content tables: what the bot is allowed to say comes only from here.

-- Region packs: one row per state (e.g. 'ka' = Karnataka), with its languages and settings.
create table public.regions (
  code text primary key check (code ~ '^[a-z]{2,3}$'),
  name jsonb not null,
  languages text[] not null check (cardinality(languages) > 0),
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger regions_updated_at before update on public.regions
  for each row execute function public.set_updated_at();
comment on table public.regions is 'Region packs: one row per state with its languages and settings.';

-- Crops grown in a region, with names and local aliases per language.
create table public.crops (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  names jsonb not null,
  aliases jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (region_code, slug)
);
create trigger crops_updated_at before update on public.crops
  for each row execute function public.set_updated_at();
comment on table public.crops is 'Crops per region with names and local aliases per language.';

-- Lexicon: local / spoken words mapped to the standard term (e.g. a Kannada pest name -> fall-armyworm).
create table public.lexicon (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  language text not null check (language ~ '^[a-z]{2,3}$'),
  term text not null check (length(trim(term)) > 0),
  canonical text not null,
  kind text not null check (kind in ('crop', 'pest', 'disease', 'symptom', 'scheme', 'place', 'other')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (region_code, language, term, canonical)
);
create index lexicon_term_trgm_idx on public.lexicon using gin (term extensions.gin_trgm_ops);
create trigger lexicon_updated_at before update on public.lexicon
  for each row execute function public.set_updated_at();
comment on table public.lexicon is 'Local/spoken words mapped to standard terms, for understanding farmers.';

-- Crop disease / pest cards (symptoms, IPM, chemical options with registry refs).
create table public.disease_cards (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  status public.card_status not null default 'draft',
  version integer not null default 1 check (version >= 1),
  reviewer text,
  reviewed_at timestamptz,
  last_verified date,
  next_review_due date,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (region_code, slug),
  -- A reviewed or published card must name its reviewer and verification date.
  constraint disease_cards_review_fields check (
    status in ('draft', 'archived')
    or (reviewer is not null and length(trim(reviewer)) > 0 and last_verified is not null)
  )
);
create index disease_cards_status_idx on public.disease_cards (status);
create index disease_cards_review_due_idx on public.disease_cards (next_review_due);
create trigger disease_cards_updated_at before update on public.disease_cards
  for each row execute function public.set_updated_at();
comment on table public.disease_cards is 'Crop disease / pest cards (symptoms, IPM, chemical options with registry refs).';

-- Government scheme cards (benefits, eligibility, documents, how to apply).
create table public.scheme_cards (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  status public.card_status not null default 'draft',
  version integer not null default 1 check (version >= 1),
  reviewer text,
  reviewed_at timestamptz,
  last_verified date,
  next_review_due date,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (region_code, slug),
  -- A reviewed or published card must name its reviewer and verification date.
  constraint scheme_cards_review_fields check (
    status in ('draft', 'archived')
    or (reviewer is not null and length(trim(reviewer)) > 0 and last_verified is not null)
  )
);
create index scheme_cards_status_idx on public.scheme_cards (status);
create index scheme_cards_review_due_idx on public.scheme_cards (next_review_due);
create trigger scheme_cards_updated_at before update on public.scheme_cards
  for each row execute function public.set_updated_at();
comment on table public.scheme_cards is 'Government scheme cards (benefits, eligibility, documents, how to apply).';

-- Short ready-made answers to common questions, each linked to source cards.
create table public.faq_items (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  status public.card_status not null default 'draft',
  version integer not null default 1 check (version >= 1),
  reviewer text,
  reviewed_at timestamptz,
  last_verified date,
  next_review_due date,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (region_code, slug),
  -- A reviewed or published card must name its reviewer and verification date.
  constraint faq_items_review_fields check (
    status in ('draft', 'archived')
    or (reviewer is not null and length(trim(reviewer)) > 0 and last_verified is not null)
  )
);
create index faq_items_status_idx on public.faq_items (status);
create index faq_items_review_due_idx on public.faq_items (next_review_due);
create trigger faq_items_updated_at before update on public.faq_items
  for each row execute function public.set_updated_at();
comment on table public.faq_items is 'Short ready-made answers to common questions, each linked to source cards.';

-- Step-by-step question trees that narrow a problem down to a card or escalation.
create table public.decision_trees (
  id uuid primary key default gen_random_uuid(),
  region_code text not null references public.regions (code) on update cascade,
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  status public.card_status not null default 'draft',
  version integer not null default 1 check (version >= 1),
  reviewer text,
  reviewed_at timestamptz,
  last_verified date,
  next_review_due date,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (region_code, slug),
  -- A reviewed or published card must name its reviewer and verification date.
  constraint decision_trees_review_fields check (
    status in ('draft', 'archived')
    or (reviewer is not null and length(trim(reviewer)) > 0 and last_verified is not null)
  )
);
create index decision_trees_status_idx on public.decision_trees (status);
create index decision_trees_review_due_idx on public.decision_trees (next_review_due);
create trigger decision_trees_updated_at before update on public.decision_trees
  for each row execute function public.set_updated_at();
comment on table public.decision_trees is 'Step-by-step question trees that narrow a problem down to a card or escalation.';

-- Pesticide registry: which active ingredient is allowed for which exact crop + pest.
-- A chemical is shown only if an 'approved' row exists for that crop + pest AND the
-- ingredient has no 'banned' / 'restricted' / 'draft_banned' row (crop_slug null = applies to all crops).
create table public.pesticide_registry (
  id uuid primary key default gen_random_uuid(),
  active_ingredient text not null check (active_ingredient = lower(trim(active_ingredient)) and length(active_ingredient) > 0),
  crop_slug text,
  pest_slug text,
  status text not null check (status in ('approved', 'restricted', 'banned', 'draft_banned')),
  formulation text,
  region_code text references public.regions (code) on update cascade,
  source_title text not null,
  source_url text,
  source_page text,
  last_verified date not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pesticide_registry_approved_needs_target check (
    status <> 'approved' or (crop_slug is not null and pest_slug is not null)
  )
);
create index pesticide_registry_lookup_idx
  on public.pesticide_registry (active_ingredient, crop_slug, pest_slug);
create trigger pesticide_registry_updated_at before update on public.pesticide_registry
  for each row execute function public.set_updated_at();
comment on table public.pesticide_registry is 'Allowed/banned pesticide active ingredients per crop + pest.';

-- Card history: a full copy of a card at every save, with what changed (diff). Append-only.
create table public.card_versions (
  id bigint generated always as identity primary key,
  card_type text not null check (card_type in ('disease', 'scheme', 'faq', 'decision_tree')),
  card_id uuid not null,
  version integer not null,
  status public.card_status not null,
  body jsonb not null,
  meta jsonb not null default '{}'::jsonb,
  diff jsonb not null default '[]'::jsonb,
  note text,
  changed_by uuid,
  changed_by_email text,
  created_at timestamptz not null default now(),
  unique (card_type, card_id, version)
);
create index card_versions_card_idx on public.card_versions (card_type, card_id);
create trigger card_versions_append_only before update or delete on public.card_versions
  for each row execute function public.prevent_change();
comment on table public.card_versions is 'Every saved version of every card, with a diff. Append-only.';
