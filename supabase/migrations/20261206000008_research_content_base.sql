-- 8) Research content base (content/ from the research pack).
--  a) Regions get a status: only 'active' / 'active_draft' regions are offered to farmers.
--  b) New "sources" table: every fact on a card points to a source ID here.
--  c) Shared content: cards and crops with no region (region_code null) apply to every region.
--     Card IDs are written in capitals (e.g. PADDY-BLAST) and are unique per card type.
--  d) Pesticide registry: new statuses (needs_verification) and the research fields
--     (scope, approved uses, crops withdrawn, verified…) kept in a "body" column.
--  e) Publish locks: card_publish_problems lists every reason a card may not be
--     published; set_card_status refuses to publish while the list is not empty.
-- Nothing is deleted: old columns stay; a few rules are widened.

-- a) Regions ---------------------------------------------------------------------
alter table public.regions add column status text not null default 'active'
  check (status in ('active', 'active_draft', 'stub', 'inactive'));
comment on column public.regions.status is 'active / active_draft = offered to farmers; stub / inactive = hidden.';

-- b) Sources ---------------------------------------------------------------------
create table public.sources (
  id text primary key check (id ~ '^[a-z0-9]+([_-][a-z0-9]+)*$'),
  title text not null check (length(trim(title)) > 0),
  url text not null,
  type text not null,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger sources_updated_at before update on public.sources
  for each row execute function public.set_updated_at();
create trigger sources_audit after insert or update or delete on public.sources
  for each row execute function public.audit_row_change();
alter table public.sources enable row level security;
revoke all on public.sources from anon;
create policy "admin select" on public.sources for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.sources for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.sources for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.sources for delete to authenticated using ((select public.is_admin()));
comment on table public.sources is 'Where facts come from (official portals, Package of Practices, gazette…). Cards cite these IDs.';

-- c) Shared content and capital card IDs -----------------------------------------
alter table public.crops alter column region_code drop not null;
alter table public.crops drop constraint crops_slug_check;
alter table public.crops add constraint crops_slug_check check (slug ~ '^[a-z0-9]+([_-][a-z0-9]+)*$');
alter table public.crops add column scientific text;
alter table public.crops add column body jsonb not null default '{}'::jsonb check (jsonb_typeof(body) = 'object');
create unique index crops_slug_unique on public.crops (slug);
comment on column public.crops.region_code is 'Empty = the crop is shared by every region.';

alter table public.lexicon add column script text;
alter table public.lexicon add column body jsonb not null default '{}'::jsonb check (jsonb_typeof(body) = 'object');

alter table public.disease_cards alter column region_code drop not null;
alter table public.scheme_cards alter column region_code drop not null;
alter table public.faq_items alter column region_code drop not null;
alter table public.decision_trees alter column region_code drop not null;
alter table public.disease_cards drop constraint disease_cards_slug_check;
alter table public.scheme_cards drop constraint scheme_cards_slug_check;
alter table public.faq_items drop constraint faq_items_slug_check;
alter table public.decision_trees drop constraint decision_trees_slug_check;
alter table public.disease_cards add constraint disease_cards_slug_check check (slug ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$');
alter table public.scheme_cards add constraint scheme_cards_slug_check check (slug ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$');
alter table public.faq_items add constraint faq_items_slug_check check (slug ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$');
alter table public.decision_trees add constraint decision_trees_slug_check check (slug ~ '^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$');
-- Cards link to each other by ID alone (e.g. card:PADDY-BLAST), so an ID is used only once.
create unique index disease_cards_slug_unique on public.disease_cards (slug);
create unique index scheme_cards_slug_unique on public.scheme_cards (slug);
create unique index faq_items_slug_unique on public.faq_items (slug);
create unique index decision_trees_slug_unique on public.decision_trees (slug);
comment on column public.disease_cards.region_code is 'Empty = shared card, used in every region.';
comment on column public.scheme_cards.region_code is 'Empty = shared card (e.g. a central scheme), used in every region.';

-- d) Pesticide registry ------------------------------------------------------------
alter table public.pesticide_registry drop constraint pesticide_registry_status_check;
alter table public.pesticide_registry add constraint pesticide_registry_status_check
  check (status in ('approved', 'needs_verification', 'restricted', 'banned', 'draft_banned'));
-- Approval now names the exact crop + card in body.approved_uses (checked below).
alter table public.pesticide_registry drop constraint pesticide_registry_approved_needs_target;
alter table public.pesticide_registry drop constraint pesticide_registry_ref_format;
alter table public.pesticide_registry add constraint pesticide_registry_ref_format
  check (ref ~ '^[a-z0-9]+([_-][a-z0-9]+)*$');
alter table public.pesticide_registry alter column source_title drop not null;
alter table public.pesticide_registry alter column last_verified drop not null;
alter table public.pesticide_registry add column body jsonb not null default '{}'::jsonb check (jsonb_typeof(body) = 'object');
-- An approved row must be checked by a person, with a date and the exact crop + card.
-- (NOT VALID: rows from before this migration are not re-checked here, but the publish
--  check below refuses them anyway because they have no approved uses.)
alter table public.pesticide_registry add constraint pesticide_registry_approved_is_verified check (
  status <> 'approved' or (
    coalesce(body ->> 'verified', 'false') = 'true'
    and body ->> 'cibrc_checked_on' is not null
    and jsonb_typeof(body -> 'approved_uses') = 'array'
    and jsonb_array_length(body -> 'approved_uses') > 0
  )
) not valid;
comment on column public.pesticide_registry.body is
  'Full entry: scope, approved_uses [{crop_id, card_id}], crops_withdrawn, order_ref, note, cibrc_checked_on, verified.';

-- e) Publish locks -----------------------------------------------------------------

-- "paraquat" and "paraquat dichloride" are the same chemical (word by word, from the start).
create or replace function public.same_ingredient(a text, b text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(trim(a)) = lower(trim(b))
      or starts_with(lower(trim(a)), lower(trim(b)) || ' ')
      or starts_with(lower(trim(b)), lower(trim(a)) || ' ');
$$;

-- Safety rule 2: returns why a chemical may not be shown on this crop + card, or null if it may.
create or replace function public.chemical_problem(
  p_chem jsonb, p_crop text, p_card text, p_region text, p_do_not jsonb
)
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_ing text := lower(trim(coalesce(p_chem ->> 'ingredient', '')));
  v_active text := coalesce(nullif(p_chem ->> 'active', ''), v_ing);
  v_ref text := p_chem ->> 'registry_ref';
  v_entry public.pesticide_registry;
  v_block public.pesticide_registry;
  v_dn text;
begin
  if v_ing = '' then
    return 'a chemical has no active ingredient';
  end if;

  -- 1-2) banned / draft-banned anywhere; restricted unless it is a crop-use withdrawal for other crops
  select e.* into v_block from public.pesticide_registry e
   where public.same_ingredient(e.active_ingredient, v_ing)
     and (e.region_code is null or p_region is null or e.region_code = p_region)
     and (
       e.status in ('banned', 'draft_banned')
       or (e.status = 'restricted' and not (
             coalesce(e.body ->> 'scope', '') = 'crop_uses_withdrawn'
             and jsonb_typeof(e.body -> 'crops_withdrawn') = 'array'
             and jsonb_array_length(e.body -> 'crops_withdrawn') > 0
             and not exists (
               select 1 from jsonb_array_elements_text(e.body -> 'crops_withdrawn') w
                where w !~ '^[a-z0-9]+([_-][a-z0-9]+)*$')
             and not ((e.body -> 'crops_withdrawn') ? p_crop)))
     )
   limit 1;
  if found then
    return format('%s is %s (registry entry "%s")', v_active, v_block.status, v_block.ref);
  end if;

  -- 3) the card's own "never recommend" list
  select d into v_dn from jsonb_array_elements_text(coalesce(p_do_not, '[]'::jsonb)) d
   where public.same_ingredient(d, v_ing) limit 1;
  if v_dn is not null then
    return format('%s is on this card''s "never recommend" list', v_active);
  end if;

  -- 4) an approved, person-checked registry entry for this exact crop + card
  if v_ref is null or v_ref = '' then
    return format('%s has no pesticide registry entry', v_active);
  end if;
  select * into v_entry from public.pesticide_registry where ref = v_ref;
  if not found then
    return format('registry entry "%s" does not exist', v_ref);
  end if;
  if v_entry.status <> 'approved' then
    return format('registry entry "%s" is %s, not approved', v_ref, v_entry.status);
  end if;
  if coalesce(v_entry.body ->> 'verified', 'false') <> 'true' then
    return format('registry entry "%s" has not been checked by a person', v_ref);
  end if;
  if v_entry.active_ingredient <> v_ing then
    return format('registry entry "%s" is for %s, not %s', v_ref, v_entry.active_ingredient, v_ing);
  end if;
  if not (coalesce(v_entry.body -> 'approved_uses', '[]'::jsonb)
          @> jsonb_build_array(jsonb_build_object('crop_id', p_crop, 'card_id', p_card))) then
    return format('registry entry "%s" is not approved for this exact crop + problem (%s / %s)', v_ref, p_crop, p_card);
  end if;
  if v_entry.region_code is not null and v_entry.region_code is distinct from p_region then
    return format('registry entry "%s" applies only to region %s', v_ref, v_entry.region_code);
  end if;

  -- 5) the card says it was checked against the label and the Package of Practices
  if coalesce(p_chem ->> 'cibrc_label_verified', 'false') <> 'true' then
    return format('%s: not yet checked against the current CIB&RC label claim', v_active);
  end if;
  if coalesce(p_chem ->> 'pop_match_verified', 'false') <> 'true' then
    return format('%s: not yet checked against the Package of Practices', v_active);
  end if;
  return null;
end;
$$;

-- How many { "en": …, "kn": … } texts are missing one of the given languages.
create or replace function public.localized_missing(p_value jsonb, p_langs text[])
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_total integer := 0;
  v_item jsonb;
begin
  if jsonb_typeof(p_value) = 'array' then
    for v_item in select value from jsonb_array_elements(p_value) loop
      v_total := v_total + public.localized_missing(v_item, p_langs);
    end loop;
    return v_total;
  end if;
  if jsonb_typeof(p_value) is distinct from 'object' or p_value = '{}'::jsonb then
    return 0;
  end if;
  if not exists (select 1 from jsonb_each(p_value) e
                  where e.key !~ '^[a-z]{2,3}$' or jsonb_typeof(e.value) <> 'string') then
    return case when exists (select 1 from unnest(p_langs) l where not (p_value ? l)) then 1 else 0 end;
  end if;
  for v_item in select value from jsonb_each(p_value) loop
    v_total := v_total + public.localized_missing(v_item, p_langs);
  end loop;
  return v_total;
end;
$$;

-- Languages a card must be complete in: its region's, or (shared card) every active region's.
create or replace function public.required_languages(p_region text)
returns text[]
language sql
stable
set search_path = ''
as $$
  select case
    when p_region is not null then coalesce((select r.languages from public.regions r where r.code = p_region), '{}'::text[])
    else coalesce((select array_agg(distinct l order by l) from public.regions r, unnest(r.languages) l
                    where r.status in ('active', 'active_draft')), array['en'])
  end;
$$;

-- Every reason this card may not be published yet (empty = it may be published).
-- The admin screen shows the same list (lib/db/publish-checks.ts).
create or replace function public.card_publish_problems(
  p_card_type text, p_card_id text, p_body jsonb, p_region text
)
returns text[]
language plpgsql
stable
set search_path = ''
as $$
declare
  v_out text[] := '{}';
  v_langs text[] := public.required_languages(p_region);
  v_n integer;
  v_lang text;
  v_chem jsonb;
  v_problem text;
  v_id text;
  v_status text;
begin
  if coalesce(p_body ->> 'notice', '') ~* 'sample' then
    v_out := array_append(v_out, 'it is marked SAMPLE');
  end if;
  if position('TODO' in p_body::text) > 0 then
    v_out := array_append(v_out, 'it still has "TODO" placeholders');
  end if;
  v_n := public.localized_missing(p_body, v_langs);
  if v_n > 0 then
    v_out := array_append(v_out, format('%s text field(s) are missing a translation', v_n));
  end if;
  foreach v_lang in array v_langs loop
    if v_lang <> 'en' and not exists (
      select 1 from jsonb_array_elements(coalesce(p_body -> 'native_review', '[]'::jsonb)) r
       where r ->> 'language' = v_lang and r ->> 'status' = 'reviewed') then
      v_out := array_append(v_out, format('a native speaker has not yet checked the %s text', v_lang));
    end if;
  end loop;

  if p_card_type = 'disease' then
    if p_body ->> 'content_depth' = 'stub' then
      v_out := array_append(v_out, 'it is only an outline (stub)');
    end if;
    if exists (
      select 1 from jsonb_array_elements(
        coalesce(p_body -> 'ipm' -> 'cultural', '[]'::jsonb)
        || coalesce(p_body -> 'ipm' -> 'mechanical', '[]'::jsonb)
        || coalesce(p_body -> 'ipm' -> 'biological', '[]'::jsonb)) x
       where x ->> 'needs_pop_check' = 'true') then
      v_out := array_append(v_out, 'a practice still needs a Package of Practices check');
    end if;
    for v_chem in select value from jsonb_array_elements(coalesce(p_body -> 'ipm' -> 'chemical', '[]'::jsonb)) loop
      v_problem := public.chemical_problem(v_chem, p_body -> 'crop' ->> 'id', p_card_id, p_region, p_body -> 'do_not');
      if v_problem is not null then
        v_out := array_append(v_out, 'chemical blocked: ' || v_problem);
      end if;
    end loop;
  elsif p_card_type = 'scheme' then
    if p_body ->> 'confidence' = 'low' then
      v_out := array_append(v_out, 'the sources are low-confidence');
    end if;
    if p_body ->> 'scheme_status' = 'uncertain' then
      v_out := array_append(v_out, 'the scheme''s status is uncertain');
    end if;
    if exists (select 1 from jsonb_array_elements(coalesce(p_body -> 'conflicts', '[]'::jsonb)) c
                where coalesce(trim(c ->> 'resolution'), '') = '') then
      v_out := array_append(v_out, 'a conflict between sources is not resolved');
    end if;
    if jsonb_array_length(coalesce(p_body -> 'eligibility', '[]'::jsonb)) = 0 then
      v_out := array_append(v_out, '"who can apply" is empty');
    end if;
  elsif p_card_type = 'faq' then
    if jsonb_array_length(coalesce(p_body -> 'card_ids', '[]'::jsonb)) = 0
       and jsonb_array_length(coalesce(p_body -> 'sources', '[]'::jsonb)) = 0 then
      v_out := array_append(v_out, 'it is not linked to any source card or source');
    end if;
  end if;

  -- FAQs and decision trees may only point to published cards.
  for v_id in
    select x from jsonb_array_elements_text(coalesce(p_body -> 'card_ids', '[]'::jsonb)) x where p_card_type = 'faq'
    union all
    select substr(o ->> 'next', 6)
      from jsonb_array_elements(coalesce(p_body -> 'nodes', '[]'::jsonb)) n,
           jsonb_array_elements(coalesce(n -> 'options', '[]'::jsonb)) o
     where p_card_type = 'decision_tree' and o ->> 'next' like 'card:%'
  loop
    v_status := null;
    select c.status::text into v_status from (
      select status, slug from public.disease_cards
      union all
      select status, slug from public.scheme_cards
    ) c where c.slug = v_id limit 1;
    if v_status is null then
      v_out := array_append(v_out, format('linked card %s does not exist', v_id));
    elsif v_status <> 'published' then
      v_out := array_append(v_out, format('linked card %s is %s, not published', v_id, v_status));
    end if;
  end loop;

  return v_out;
end;
$$;

-- Same as migration 7, but publishing now runs card_publish_problems.
create or replace function public.set_card_status(
  p_card_type text,
  p_id uuid,
  p_status public.card_status,
  p_reviewer text default null,
  p_last_verified date default null,
  p_next_review_due date default null,
  p_note text default null,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_table text := public.card_table_name(p_card_type);
  v_old public.card_status;
  v_version integer;
  v_body jsonb;
  v_slug text;
  v_region text;
  v_reviewer text;
  v_problems text[];
begin
  perform public.assert_can_edit_content();
  -- Allows this transaction to write card tables (see enforce_card_functions).
  perform set_config('app.card_write', 'on', true);
  if v_table is null then
    raise exception 'Unknown card type: %', p_card_type;
  end if;

  execute format('select status, version, body, slug, region_code from public.%I where id = $1 for update', v_table)
    into v_old, v_version, v_body, v_slug, v_region using p_id;
  if v_version is null then
    raise exception 'Card not found';
  end if;
  if p_expected_version is not null and p_expected_version <> v_version then
    raise exception 'This card was changed by someone else (now version %). Reload the page and try again.', v_version;
  end if;

  if not (
    (v_old = 'draft' and p_status in ('reviewed', 'archived')) or
    (v_old = 'reviewed' and p_status in ('published', 'draft', 'archived')) or
    (v_old = 'published' and p_status in ('draft', 'archived')) or
    (v_old = 'archived' and p_status = 'draft')
  ) then
    raise exception 'A % card cannot be moved to %', v_old, p_status;
  end if;

  if p_status = 'reviewed' then
    v_reviewer := nullif(trim(coalesce(p_reviewer, '')), '');
    if v_reviewer is null then
      raise exception 'Reviewer name is required to mark a card as reviewed';
    end if;
    if p_last_verified is null then
      raise exception 'Last verified date is required to mark a card as reviewed';
    end if;
    if p_last_verified > current_date then
      raise exception 'Last verified date cannot be in the future';
    end if;
    if p_next_review_due is null or p_next_review_due <= p_last_verified then
      raise exception 'Next review date must be after the last verified date';
    end if;
  end if;

  if p_status = 'published' then
    v_problems := public.card_publish_problems(p_card_type, v_slug, v_body, v_region);
    if cardinality(v_problems) > 0 then
      raise exception 'Cannot publish yet: %', array_to_string(v_problems, '; ');
    end if;
  end if;

  execute format(
    'update public.%I set
       status = $2,
       version = version + 1,
       reviewer = case when $2 = ''reviewed'' then $3 when $2 = ''draft'' then null else reviewer end,
       reviewed_at = case when $2 = ''reviewed'' then now() when $2 = ''draft'' then null else reviewed_at end,
       last_verified = case when $2 = ''reviewed'' then $4 else last_verified end,
       next_review_due = case when $2 = ''reviewed'' then $5 else next_review_due end,
       published_at = case when $2 = ''published'' then now() when $2 = ''draft'' then null else published_at end,
       updated_by = $6
     where id = $1 returning version, reviewer', v_table)
    into v_version, v_reviewer
    using p_id, p_status, v_reviewer, p_last_verified, p_next_review_due, auth.uid();

  insert into public.card_versions
    (card_type, card_id, version, status, body, meta, diff, note, changed_by, changed_by_email)
  values
    (p_card_type, p_id, v_version, p_status, v_body,
     jsonb_build_object('previous_status', v_old, 'reviewer', v_reviewer,
                        'last_verified', p_last_verified, 'next_review_due', p_next_review_due),
     jsonb_build_array(jsonb_build_object('path', 'status', 'op', 'changed', 'from', v_old, 'to', p_status)),
     p_note, auth.uid(), auth.jwt() ->> 'email');

  insert into public.audit_log (actor_id, actor_email, action, entity_type, entity_id, details)
  values (auth.uid(), auth.jwt() ->> 'email', 'card.status', p_card_type, p_id::text,
          jsonb_build_object('slug', v_slug, 'region_code', v_region, 'from', v_old, 'to', p_status,
                             'reviewer', v_reviewer, 'version', v_version, 'note', p_note));

  return jsonb_build_object('id', p_id, 'version', v_version, 'status', p_status);
end;
$$;

-- Not-logged-in visitors cannot call any of these.
revoke execute on function public.same_ingredient(text, text) from public, anon;
revoke execute on function public.chemical_problem(jsonb, text, text, text, jsonb) from public, anon;
revoke execute on function public.localized_missing(jsonb, text[]) from public, anon;
revoke execute on function public.required_languages(text) from public, anon;
revoke execute on function public.card_publish_problems(text, text, jsonb, text) from public, anon;
grant execute on function public.same_ingredient(text, text) to authenticated, service_role;
grant execute on function public.chemical_problem(jsonb, text, text, text, jsonb) to authenticated, service_role;
grant execute on function public.localized_missing(jsonb, text[]) to authenticated, service_role;
grant execute on function public.required_languages(text) to authenticated, service_role;
grant execute on function public.card_publish_problems(text, text, jsonb, text) to authenticated, service_role;
