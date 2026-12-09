-- 12) Complaint register + status tracking (owner's decision, 8 Dec 2026).
-- A farmer registers a problem and gets a number like RM-2026-458712. With that
-- number anyone can see the status and its timeline (never the description).
-- Minimum data: no name or phone number is asked for. Complaints belong to the
-- session, so "Delete my data" removes them too.

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  ticket text not null unique check (ticket ~ '^RM-[0-9]{4}-[0-9]{6}$'),
  session_id uuid not null references public.sessions (id) on delete cascade,
  category text not null check (category in ('crop', 'scheme', 'market', 'weather', 'other')),
  description text not null check (char_length(description) between 1 and 1000),
  language text not null default 'kn',
  input_mode text not null default 'text' check (input_mode in ('text', 'voice')),
  status text not null default 'received' check (status in ('received', 'in_review', 'resolved', 'closed')),
  -- Shown to the farmer on the status page.
  reply text check (reply is null or char_length(reply) <= 1000),
  -- For the team only.
  staff_note text check (staff_note is null or char_length(staff_note) <= 2000),
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index complaints_status_idx on public.complaints (status, created_at desc);
create index complaints_session_idx on public.complaints (session_id);
create trigger complaints_updated_at before update on public.complaints
  for each row execute function public.set_updated_at();
comment on table public.complaints is 'Problems registered by farmers; tracked by ticket number.';

-- The timeline the farmer sees: one row per status, written by the database itself.
create table public.complaint_events (
  id bigint generated always as identity primary key,
  complaint_id uuid not null references public.complaints (id) on delete cascade,
  status text not null check (status in ('received', 'in_review', 'resolved', 'closed')),
  created_at timestamptz not null default now()
);
create index complaint_events_complaint_idx on public.complaint_events (complaint_id, created_at);

create or replace function public.log_complaint_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into public.complaint_events (complaint_id, status) values (new.id, new.status);
  end if;
  return new;
end
$$;
revoke execute on function public.log_complaint_status() from public, anon, authenticated;
create trigger complaints_log_status after insert or update of status on public.complaints
  for each row execute function public.log_complaint_status();

alter table public.complaints enable row level security;
alter table public.complaint_events enable row level security;
revoke all on public.complaints from anon;
revoke all on public.complaint_events from anon;
-- Admins read and update; the server (service role) creates complaints and looks up status.
create policy "admin select" on public.complaints for select to authenticated using ((select public.is_admin()));
create policy "admin update" on public.complaints for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admin select" on public.complaint_events for select to authenticated using ((select public.is_admin()));
