-- Private editorial decisions. A Vault proposal stays attached to its source
-- correction. The ledger contains no duplicate of a practitioner's recipe.
create table public.owner_reviews (
  id uuid primary key default gen_random_uuid(),
  correction_id uuid unique references public.corrections(id) on delete cascade,
  plant jsonb,
  submitted_by text not null,
  submitted_at timestamptz not null default now(),
  decision text check (decision in ('approved','returned')),
  reason text,
  decided_by text,
  decided_at timestamptz,
  check ((correction_id is null) <> (plant is null)),
  check (plant is null or (jsonb_typeof(plant)='object' and
          plant ?& array['local_name','source'] and
          length(btrim(plant->>'local_name')) > 0 and length(btrim(plant->>'source')) > 0)),
  check ((decision is null and reason is null and decided_by is null and decided_at is null)
      or (decision is not null and reason is not null and length(btrim(reason)) between 1 and 600
          and decided_by is not null and decided_at is not null))
);
create index owner_waiting on public.owner_reviews(submitted_at,id) where decision is null;
create index owner_done on public.owner_reviews(decided_at desc) where decision is not null;
create unique index owner_pending_plant on public.owner_reviews
  (lower(plant->>'local_name'), lower(coalesce(plant->>'language','')),
   lower(coalesce(plant->>'region','')), lower(coalesce(plant->>'botanical','')))
  where plant is not null and decision is null;
alter table public.owner_reviews enable row level security;
revoke all on public.owner_reviews from public, anon, authenticated, service_role;
grant select, insert(plant, submitted_by) on public.owner_reviews to service_role;

-- New and existing formulation suggestions enter review. Transcript edits and
-- practitioner edits follow their own workflows.
create function public.enqueue_owner_correction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.owner_reviews(correction_id, submitted_by, submitted_at)
    values (new.id, coalesce(new.reviewer_ref,'Unattributed'),coalesce(new.created_at,now()));
  return new;
end $$;
revoke all on function public.enqueue_owner_correction() from public, anon, authenticated;
create trigger owner_correction after insert on public.corrections for each row
  when (new.source='admin_review' and new.formulation_id is not null and new.media_id is null)
  execute function public.enqueue_owner_correction();
insert into public.owner_reviews(correction_id, submitted_by, submitted_at)
  select id,coalesce(reviewer_ref,'Unattributed'),coalesce(created_at,now()) from public.corrections
  where source='admin_review' and formulation_id is not null and media_id is null
  on conflict (correction_id) do nothing;

-- PostgREST receives metadata for the list. Original values and evidence
-- are fetched separately, on demand, after owner authentication.
create view public.owner_review_index with (security_invoker = true) as
select r.id,r.submitted_at,r.submitted_by,r.decision,r.decided_at,r.decided_by,
       r.plant->>'local_name' as local_name,c.field,f.short_code
from public.owner_reviews r left join public.corrections c on c.id=r.correction_id
left join public.formulations f on f.id=c.formulation_id;
revoke all on public.owner_review_index from public, anon, authenticated;
grant select on public.owner_review_index to service_role;

-- A single winner, including across two open tabs. The owner can return
-- an outdated proposal but cannot approve it after the field has changed.
create function public.decide_owner_review(p_id uuid,p_decision text,p_reason text,p_owner text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  item public.owner_reviews%rowtype;
  matched boolean;
begin
  if p_owner is null or p_owner !~ '^[A-Z]{2,4}-[A-Z0-9]{4,8}$' or
     p_decision is null or p_decision not in ('approved','returned') or
     p_reason is null or length(btrim(p_reason)) not between 1 and 600 then
    raise exception 'invalid decision';
  end if;
  select * into item from public.owner_reviews where id=p_id for update;
  if not found or item.decision is not null then return 'conflict'; end if;
  if p_decision='approved' and item.correction_id is not null then
    select f.status='active' and c.source='admin_review' and c.practitioner_id=f.practitioner_id
      and c.field in ('condition_local','condition_std','plants','preparation','dosage','notes')
      and (to_jsonb(f)->c.field) is not distinct from coalesce(c.before_value,'null'::jsonb)
      into matched from public.corrections c join public.formulations f on c.formulation_id=f.id
      where c.id=item.correction_id for update of c,f;
    if matched is not true then return 'stale'; end if;
  end if;
  if p_decision='approved' and item.plant is not null and
     coalesce(btrim(item.plant->>'botanical'),'')='' then return 'incomplete'; end if;
  update public.owner_reviews set decision=p_decision,reason=btrim(p_reason),
    decided_by=p_owner,decided_at=now() where id=p_id;
  return p_decision;
end $$;
revoke all on function public.decide_owner_review(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.decide_owner_review(uuid,text,text,text) to service_role;
