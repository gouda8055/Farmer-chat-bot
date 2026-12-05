-- 1) Extensions and shared helpers.
-- pgvector: stores AI "embeddings" so we can find cards with similar meaning.
-- pg_trgm: fuzzy text matching, so misspelt or mis-transcribed words still match.
create schema if not exists extensions;
create extension if not exists vector with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Workflow status shared by every kind of card.
create type public.card_status as enum ('draft', 'reviewed', 'published', 'archived');

-- True only for logged-in users whose app_metadata.role is 'admin'.
-- app_metadata can only be changed with the service-role key, never by the user.
create or replace function public.is_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin', false);
$$;

-- Keeps updated_at current on every UPDATE.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Blocks UPDATE/DELETE on history tables (they are append-only).
create or replace function public.prevent_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception '% is append-only: rows cannot be changed or deleted', tg_table_name;
end;
$$;
