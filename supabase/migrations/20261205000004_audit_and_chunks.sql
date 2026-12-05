-- 4) Audit log and search chunks.

-- Who did what and when (admin edits, publishing, seeding). Append-only.
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_entity_idx on public.audit_log (entity_type, entity_id);
create index audit_log_created_idx on public.audit_log (created_at desc);
create trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.prevent_change();
comment on table public.audit_log is 'Record of every admin action. Append-only.';

-- Search chunks: small pieces of PUBLISHED cards, searchable by keywords,
-- fuzzy spelling (trigram) and meaning (embedding vector, 768 dimensions).
create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  card_type text not null check (card_type in ('disease', 'scheme', 'faq', 'decision_tree')),
  card_id uuid not null,
  card_version integer not null,
  region_code text not null references public.regions (code) on update cascade,
  section text not null,
  language text not null,
  text text not null check (length(trim(text)) > 0),
  -- 'simple' config: no stemming, so it works the same for Kannada and English.
  tsv tsvector generated always as (to_tsvector('simple', text)) stored,
  embedding extensions.vector(768),
  created_at timestamptz not null default now()
);
create index chunks_card_idx on public.chunks (card_type, card_id);
create index chunks_region_lang_idx on public.chunks (region_code, language);
create index chunks_tsv_idx on public.chunks using gin (tsv);
create index chunks_text_trgm_idx on public.chunks using gin (text extensions.gin_trgm_ops);
create index chunks_embedding_hnsw_idx on public.chunks
  using hnsw (embedding extensions.vector_cosine_ops);
comment on table public.chunks is 'Searchable pieces of published cards (keywords, fuzzy, meaning).';
