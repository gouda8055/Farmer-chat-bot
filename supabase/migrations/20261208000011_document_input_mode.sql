-- 11) A farmer can now send a photo or PDF of a document ("Read my document").
-- The document itself is never stored; only a note that one was sent, and the answer.
alter table public.messages drop constraint messages_input_mode_check;
alter table public.messages add constraint messages_input_mode_check
  check (input_mode in ('voice', 'text', 'button', 'document'));
