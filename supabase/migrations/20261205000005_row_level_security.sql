-- 5) Row Level Security on EVERY table.
-- Nobody who is not logged in (anon) can touch any table directly.
-- Logged-in users can act only if they are admins (public.is_admin()).
-- Farmer-facing features run on the server with the service-role key, which bypasses RLS
-- and is never sent to the browser.

alter table public.regions enable row level security;
alter table public.crops enable row level security;
alter table public.lexicon enable row level security;
alter table public.disease_cards enable row level security;
alter table public.scheme_cards enable row level security;
alter table public.faq_items enable row level security;
alter table public.decision_trees enable row level security;
alter table public.pesticide_registry enable row level security;
alter table public.card_versions enable row level security;
alter table public.sessions enable row level security;
alter table public.consents enable row level security;
alter table public.messages enable row level security;
alter table public.answers enable row level security;
alter table public.feedback enable row level security;
alter table public.escalations enable row level security;
alter table public.tts_cache enable row level security;
alter table public.recordings enable row level security;
alter table public.audit_log enable row level security;
alter table public.chunks enable row level security;

-- Belt and braces: remove the default table permissions for not-logged-in visitors.
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from anon;

-- Content: admins can read, add and edit. Cards and regions are never deleted (archive instead).
create policy "admin select" on public.regions for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.regions for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.regions for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin select" on public.disease_cards for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.disease_cards for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.disease_cards for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin select" on public.scheme_cards for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.scheme_cards for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.scheme_cards for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin select" on public.faq_items for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.faq_items for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.faq_items for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin select" on public.decision_trees for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.decision_trees for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.decision_trees for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));

-- Reference lists: admins can also delete rows (each delete is written to audit_log by the app).
create policy "admin select" on public.crops for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.crops for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.crops for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.crops for delete to authenticated using ((select public.is_admin()));
create policy "admin select" on public.lexicon for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.lexicon for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.lexicon for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.lexicon for delete to authenticated using ((select public.is_admin()));
create policy "admin select" on public.pesticide_registry for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.pesticide_registry for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.pesticide_registry for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.pesticide_registry for delete to authenticated using ((select public.is_admin()));
create policy "admin select" on public.chunks for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.chunks for insert to authenticated with check ((select public.is_admin()));
create policy "admin update" on public.chunks for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin delete" on public.chunks for delete to authenticated using ((select public.is_admin()));

-- History: admins can read and add, never change (also blocked by triggers).
create policy "admin select" on public.card_versions for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.card_versions for insert to authenticated with check ((select public.is_admin()));
create policy "admin select" on public.audit_log for select to authenticated using ((select public.is_admin()));
create policy "admin insert" on public.audit_log for insert to authenticated with check ((select public.is_admin()));

-- Farmer data: admins can only read. Written by the server (service role) only.
create policy "admin select" on public.sessions for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.consents for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.messages for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.answers for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.feedback for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.tts_cache for select to authenticated using ((select public.is_admin()));
create policy "admin select" on public.recordings for select to authenticated using ((select public.is_admin()));

-- Escalations: admins can read and update (assign, resolve).
create policy "admin select" on public.escalations for select to authenticated using ((select public.is_admin()));
create policy "admin update" on public.escalations for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
