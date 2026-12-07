-- 10) Testing aid (owner's decision, 7 Dec 2026): keep the real IP address a
-- question came from, for 7 days only, so the admin "Questions" page can tell
-- test devices apart. It is kept in its own table so it can be wiped on time
-- without touching the conversation itself.

create table public.request_ips (
  message_id uuid primary key references public.messages (id) on delete cascade,
  ip inet not null,
  delete_after timestamptz not null default (now() + interval '7 days'),
  created_at timestamptz not null default now()
);
create index request_ips_cleanup_idx on public.request_ips (delete_after);
comment on table public.request_ips is 'IP address per farmer question, auto-deleted after 7 days (testing only).';

alter table public.request_ips enable row level security;
revoke all on public.request_ips from anon;
-- Admins may only read; the server (service role) writes and wipes.
create policy "admin select" on public.request_ips for select to authenticated
  using ((select public.is_admin()) and delete_after > now());

-- Wipes IP addresses older than 7 days. Called by the server on every question,
-- and every hour by pg_cron where it is available.
create or replace function public.purge_expired_ips() returns integer
language sql security definer set search_path = public as $$
  with gone as (delete from public.request_ips where delete_after <= now() returning 1)
  select count(*)::integer from gone
$$;
revoke execute on function public.purge_expired_ips() from public, anon, authenticated;
grant execute on function public.purge_expired_ips() to service_role;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('purge-expired-ips', '17 * * * *', 'select public.purge_expired_ips()');
  end if;
end
$$;
