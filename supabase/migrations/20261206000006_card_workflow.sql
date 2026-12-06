-- 6) Card workflow: safe saving and draft -> reviewed -> published.
-- Every save goes through these functions so that the card, its history row
-- (card_versions) and the audit_log row are written together, or not at all.

-- Registry rows get a short, stable reference that cards point to.
alter table public.pesticide_registry add column ref text;
update public.pesticide_registry set ref = id::text where ref is null;
alter table public.pesticide_registry alter column ref set not null;
alter table public.pesticide_registry add constraint pesticide_registry_ref_key unique (ref);
alter table public.pesticide_registry add constraint pesticide_registry_ref_format
  check (ref ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

-- Maps a card type to its table.
create or replace function public.card_table_name(p_card_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_card_type
    when 'disease' then 'disease_cards'
    when 'scheme' then 'scheme_cards'
    when 'faq' then 'faq_items'
    when 'decision_tree' then 'decision_trees'
  end;
$$;

-- Only admins, trusted server jobs (service role) or the database owner
-- (Supabase SQL editor) may change content.
create or replace function public.assert_can_edit_content()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not (public.is_admin()
          or auth.role() = 'service_role'
          or current_user in ('service_role', 'postgres')) then
    raise exception 'Only admins can change content' using errcode = '42501';
  end if;
end;
$$;

-- Safety rule 2: a chemical is allowed only if its registry row is approved for this
-- exact crop + pest, and the ingredient is not banned / restricted / draft-banned.
create or replace function public.assert_chemical_allowed(
  p_ingredient text, p_crop text, p_pest text, p_ref text, p_region text
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_entry public.pesticide_registry;
  v_ingredient text := lower(trim(coalesce(p_ingredient, '')));
  v_block public.pesticide_registry;
begin
  select * into v_entry from public.pesticide_registry where ref = p_ref;
  if not found then
    raise exception 'Chemical "%": registry entry "%" does not exist', v_ingredient, p_ref;
  end if;
  if v_entry.status <> 'approved' then
    raise exception 'Chemical "%": registry entry "%" is %, not approved', v_ingredient, p_ref, v_entry.status;
  end if;
  if v_entry.active_ingredient <> v_ingredient
     or v_entry.crop_slug is distinct from p_crop
     or v_entry.pest_slug is distinct from p_pest then
    raise exception 'Chemical "%": registry entry "%" is for % on % / %, not this card''s crop % / pest %',
      v_ingredient, p_ref, v_entry.active_ingredient, v_entry.crop_slug, v_entry.pest_slug, p_crop, p_pest;
  end if;
  if v_entry.region_code is not null and v_entry.region_code <> p_region then
    raise exception 'Chemical "%": registry entry "%" applies only to region %', v_ingredient, p_ref, v_entry.region_code;
  end if;
  select * into v_block from public.pesticide_registry
   where active_ingredient = v_ingredient
     and status in ('banned', 'restricted', 'draft_banned')
     and (crop_slug is null or crop_slug = p_crop)
     and (pest_slug is null or pest_slug = p_pest)
     and (region_code is null or region_code = p_region)
   limit 1;
  if found then
    raise exception 'Chemical "%" is % (registry entry "%")', v_ingredient, v_block.status, v_block.ref;
  end if;
end;
$$;

-- Create or edit a card's content. Editing always moves the card back to draft
-- (it leaves farmer answers until it is reviewed and published again).
create or replace function public.save_card(
  p_card_type text,
  p_region_code text,
  p_slug text,
  p_body jsonb,
  p_diff jsonb default '[]'::jsonb,
  p_note text default null,
  p_id uuid default null,
  p_expected_version integer default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_table text := public.card_table_name(p_card_type);
  v_id uuid;
  v_version integer;
  v_status public.card_status;
  v_old_status public.card_status;
  v_old_version integer;
  v_slug text;
  v_region text;
  v_action text;
begin
  perform public.assert_can_edit_content();
  if v_table is null then
    raise exception 'Unknown card type: %', p_card_type;
  end if;

  if p_id is null then
    execute format(
      'insert into public.%I (region_code, slug, body, updated_by) values ($1, $2, $3, $4)
       returning id, version, status, slug, region_code', v_table)
      into v_id, v_version, v_status, v_slug, v_region
      using p_region_code, p_slug, p_body, auth.uid();
    v_action := 'card.create';
  else
    execute format('select status, version from public.%I where id = $1 for update', v_table)
      into v_old_status, v_old_version using p_id;
    if v_old_version is null then
      raise exception 'Card not found';
    end if;
    if p_expected_version is not null and p_expected_version <> v_old_version then
      raise exception 'This card was changed by someone else (now version %). Reload the page and try again.', v_old_version;
    end if;
    execute format(
      'update public.%I set body = $2, version = version + 1, status = ''draft'',
         reviewer = null, reviewed_at = null, published_at = null, updated_by = $3
       where id = $1 returning id, version, status, slug, region_code', v_table)
      into v_id, v_version, v_status, v_slug, v_region
      using p_id, p_body, auth.uid();
    v_action := 'card.update';
  end if;

  insert into public.card_versions
    (card_type, card_id, version, status, body, meta, diff, note, changed_by, changed_by_email)
  values
    (p_card_type, v_id, v_version, v_status, p_body,
     jsonb_build_object('previous_status', v_old_status, 'slug', v_slug, 'region_code', v_region),
     coalesce(p_diff, '[]'::jsonb), p_note, auth.uid(), auth.jwt() ->> 'email');

  insert into public.audit_log (actor_id, actor_email, action, entity_type, entity_id, details)
  values (auth.uid(), auth.jwt() ->> 'email', v_action, p_card_type, v_id::text,
          jsonb_build_object('slug', v_slug, 'region_code', v_region, 'version', v_version,
                             'previous_status', v_old_status,
                             'changed_fields', jsonb_array_length(coalesce(p_diff, '[]'::jsonb)),
                             'note', p_note));

  return jsonb_build_object('id', v_id, 'version', v_version, 'status', v_status);
end;
$$;

-- Move a card through the workflow:
--   draft -> reviewed (reviewer name + last verified date required)
--   reviewed -> published (blocked for SAMPLE cards and disallowed chemicals)
--   reviewed/published -> draft (send back), any -> archived, archived -> draft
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
  v_chem jsonb;
begin
  perform public.assert_can_edit_content();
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
    if coalesce(v_body ->> 'notice', '') ~* 'sample' then
      raise exception 'This card is marked SAMPLE and can never be published. Replace it with verified content and remove the warning label first.';
    end if;
    if p_card_type = 'disease' then
      for v_chem in select * from jsonb_array_elements(coalesce(v_body -> 'ipm' -> 'chemical', '[]'::jsonb))
      loop
        perform public.assert_chemical_allowed(
          v_chem ->> 'active_ingredient', v_body -> 'crop' ->> 'slug', v_body ->> 'pest_slug',
          v_chem ->> 'registry_ref', v_region);
      end loop;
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
revoke execute on function public.card_table_name(text) from public, anon;
revoke execute on function public.assert_can_edit_content() from public, anon;
revoke execute on function public.assert_chemical_allowed(text, text, text, text, text) from public, anon;
revoke execute on function public.save_card(text, text, text, jsonb, jsonb, text, uuid, integer) from public, anon;
revoke execute on function public.set_card_status(text, uuid, public.card_status, text, date, date, text, integer) from public, anon;
grant execute on function public.card_table_name(text) to authenticated, service_role;
grant execute on function public.assert_can_edit_content() to authenticated, service_role;
grant execute on function public.assert_chemical_allowed(text, text, text, text, text) to authenticated, service_role;
grant execute on function public.save_card(text, text, text, jsonb, jsonb, text, uuid, integer) to authenticated, service_role;
grant execute on function public.set_card_status(text, uuid, public.card_status, text, date, date, text, integer) to authenticated, service_role;
