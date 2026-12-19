-- Private, one-use review cards. Authorisation lives in the channel server.
-- No model, web client or authenticated PostgREST user holds the service key.
create table public.practitioner_reviews (
  id uuid primary key default gen_random_uuid(),
  practitioner_id uuid not null references public.practitioners(id) on delete cascade,
  channel text not null, code text not null, operation text not null,
  topic text, draft jsonb, reason text, decision text, decided_at timestamptz,
  created_at timestamptz not null default now(),
  unique (practitioner_id,channel,code),
  check (decision in ('approved','returned','superseded','expired')),
  check (decision is not null or draft is not null),
  check (length(reason) between 1 and 400)
);
create unique index practitioner_waiting on public.practitioner_reviews(practitioner_id,channel)
  where decision is null;
create index practitioner_lessons on public.practitioner_reviews(practitioner_id,channel,md5(topic),decided_at desc)
  where reason is not null;
alter table public.practitioner_reviews enable row level security;
revoke all on public.practitioner_reviews from public,anon,authenticated,service_role;
grant select on public.practitioner_reviews to service_role;

create function public.practitioner_review(p_owner uuid,p_channel text,p_action text,
    p_code text default null,p_draft jsonb default null,p_reason text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  item public.practitioner_reviews%rowtype;
  advice jsonb;
begin
  perform 1 from public.practitioners where id=p_owner for update;
  if not found then return null; end if;
  update public.practitioner_reviews set draft=null,decision='expired',decided_at=now()
    where practitioner_id=p_owner and decision is null and created_at<=now()-interval '10 minutes';
  if p_action in ('stage','clear') then
    update public.practitioner_reviews set draft=null,decision='superseded',decided_at=now()
      where practitioner_id=p_owner and channel=p_channel and decision is null;
    if p_action='clear' then return null; end if;
    insert into public.practitioner_reviews(practitioner_id,channel,code,operation,topic,draft)
      values(p_owner,p_channel,p_code,p_draft->>'name',p_draft->>'topic',p_draft);
    select jsonb_agg(note order by decided_at desc) into advice from (
      select decision || ' · ' || reason as note, decided_at from public.practitioner_reviews where practitioner_id=p_owner and channel=p_channel
        and md5(topic)=md5(p_draft->>'topic') and topic=p_draft->>'topic' and reason is not null order by decided_at desc limit 3
    ) h;
    return coalesce(advice,'[]'::jsonb);
  end if;
  if p_action is null or p_action not in ('approved','returned') then raise exception 'invalid review'; end if;
  update public.practitioner_reviews set decision=p_action,decided_at=now(),
    reason=case when topic is not null then nullif(btrim(p_reason),'') end
    where practitioner_id=p_owner and channel=p_channel and code=p_code and decision is null
    returning * into item;
  if not found then return null; end if;
  update public.practitioner_reviews set draft=null where id=item.id;
  return item.draft;
end $$;
revoke all on function public.practitioner_review(uuid,text,text,text,jsonb,text) from public,anon,authenticated;
grant execute on function public.practitioner_review(uuid,text,text,text,jsonb,text) to service_role;

-- Compare and change all reviewed fields under the same row lock. A stale
-- decision cannot overwrite a more recent correction or leave a partial edit.
create function public.apply_reviewed_edit(p_owner uuid,p_record uuid,p_before jsonb,p_after jsonb,
    p_model text,p_provider text)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  original public.formulations%rowtype;
  revised public.formulations%rowtype;
  k text;
begin
  select * into original from public.formulations where id=p_record and practitioner_id=p_owner
    and status='active' for update;
  if not found or p_before is null or p_after is null or p_after='{}'::jsonb then return false; end if;
  for k in select jsonb_object_keys(p_after) loop
    if k not in ('plants','notes','dosage','preparation','condition_local','condition_std')
       or (to_jsonb(original)->k) is distinct from (p_before->k) then return false; end if;
  end loop;
  revised := jsonb_populate_record(original,p_after);
  insert into public.corrections(practitioner_id,formulation_id,field,before_value,after_value,source,model,provider)
    select p_owner,p_record,key,p_before->key,value,'practitioner_edit',p_model,p_provider from jsonb_each(p_after);
  update public.formulations set plants=revised.plants,notes=revised.notes,
    dosage=revised.dosage,preparation=revised.preparation,condition_std=revised.condition_std,
    condition_local=revised.condition_local,updated_at=now() where id=p_record;
  return true;
end $$;
revoke all on function public.apply_reviewed_edit(uuid,uuid,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.apply_reviewed_edit(uuid,uuid,jsonb,jsonb,text,text) to service_role;
