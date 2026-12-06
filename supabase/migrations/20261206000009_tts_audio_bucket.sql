-- Read-aloud audio cache (CLAUDE.md voice rule: never pay twice for the same audio).
-- A PRIVATE storage bucket: only the server (service role) reads and writes it.
-- No policies are added on storage.objects, so browsers cannot list or fetch these files directly.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('tts-audio', 'tts-audio', false, 5242880, array['audio/mpeg'])
on conflict (id) do nothing;
