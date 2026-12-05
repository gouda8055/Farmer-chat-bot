-- 3) Conversation tables. Minimum data only: no names, no raw phone numbers.
-- Deleting a session (DPDP deletion request) removes everything linked to it.

-- One row per farmer conversation; session_hash is a salted hash, never the raw id.
create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  session_hash text not null unique,
  region_code text references public.regions (code) on update cascade,
  language text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
comment on table public.sessions is 'Farmer conversations, identified only by a salted hash.';

-- What the farmer agreed to (e.g. keep recordings longer than 90 days).
create table public.consents (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  purpose text not null check (purpose in ('store_recordings', 'use_for_improvement')),
  granted boolean not null,
  policy_version text not null,
  created_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
create index consents_session_idx on public.consents (session_id);
comment on table public.consents is 'Consent choices per session (e.g. keeping recordings).';

-- Each thing said: farmer questions and bot replies (text / transcript).
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  role text not null check (role in ('farmer', 'bot')),
  input_mode text check (input_mode in ('voice', 'text', 'button')),
  language text,
  text text not null,
  transcript_confidence real check (transcript_confidence between 0 and 1),
  created_at timestamptz not null default now()
);
create index messages_session_idx on public.messages (session_id, created_at);
comment on table public.messages is 'Farmer questions and bot replies as text.';

-- How each answer was produced: ladder level, sources and a trace.
create table public.answers (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  question_message_id uuid references public.messages (id) on delete cascade,
  ladder_level text not null check (ladder_level in ('L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'L8')),
  display_text text not null,
  spoken_text text not null check (char_length(spoken_text) <= 400),
  -- [{card_type, card_id, version, source_name, last_verified}]
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  trace jsonb not null default '{}'::jsonb,
  escalated boolean not null default false,
  created_at timestamptz not null default now()
);
create index answers_session_idx on public.answers (session_id);
comment on table public.answers is 'Bot answers with ladder level, source cards and trace.';

-- Thumbs up / down from farmers on an answer.
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  answer_id uuid not null references public.answers (id) on delete cascade,
  rating text not null check (rating in ('helpful', 'not_helpful')),
  reason text,
  created_at timestamptz not null default now()
);
create index feedback_answer_idx on public.feedback (answer_id);
comment on table public.feedback is 'Farmer ratings of answers.';

-- Questions the bot could not answer safely, for a human expert to follow up.
create table public.escalations (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  answer_id uuid references public.answers (id) on delete set null,
  question_message_id uuid references public.messages (id) on delete set null,
  reason text not null,
  status text not null default 'open' check (status in ('open', 'in_progress', 'resolved', 'closed')),
  assigned_to uuid,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz
);
create index escalations_status_idx on public.escalations (status, created_at);
create trigger escalations_updated_at before update on public.escalations
  for each row execute function public.set_updated_at();
comment on table public.escalations is 'Questions handed to a human expert.';

-- Generated speech audio, keyed by hash(text + language + voice) so we never pay twice.
create table public.tts_cache (
  cache_key text primary key check (cache_key ~ '^[0-9a-f]{64}$'),
  language text not null,
  voice text not null,
  provider text not null,
  storage_path text not null,
  char_count integer not null check (char_count > 0),
  hit_count integer not null default 0,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now()
);
comment on table public.tts_cache is 'Cached text-to-speech audio files.';

-- Raw voice recordings (file lives in Storage). Deleted after 90 days unless consent says keep.
create table public.recordings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions (id) on delete cascade,
  message_id uuid references public.messages (id) on delete set null,
  storage_path text not null,
  duration_ms integer not null check (duration_ms between 0 and 31000),
  sample_rate integer not null default 16000,
  keep_beyond_90_days boolean not null default false,
  delete_after timestamptz not null default (now() + interval '90 days'),
  deleted_at timestamptz,
  created_at timestamptz not null default now()
);
create index recordings_cleanup_idx on public.recordings (delete_after) where deleted_at is null;
comment on table public.recordings is 'Voice recordings metadata; auto-deleted after 90 days unless consented.';
