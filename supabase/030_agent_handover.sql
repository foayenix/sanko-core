-- The turn and its checkpoint commit together. Existing practitioner scoping,
-- message erasure, account export and deletion apply to both.
alter table public.agent_messages add column if not exists handover jsonb;
comment on column public.agent_messages.handover is
  'Versioned navigation hint on the last message in a turn. Never consent or proof of a record read.';
