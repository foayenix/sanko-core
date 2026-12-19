-- Private Vault lookup. The server supplies the authenticated practitioner ID.
-- Match literal fragments, never user-supplied patterns. Preserve spellings on output.
create function public.search_vault_formulations(
  p_owner uuid, p_query text, p_from date, p_to date, p_offset integer, p_limit integer
) returns table(short_code text, condition_local text, condition_std text, created_at timestamptz)
language sql stable security invoker set search_path = pg_catalog, public
as $$
  with terms as (
    select distinct term from regexp_split_to_table(
      lower(regexp_replace(normalize(left(coalesce(p_query,''),160), NFD),
                           U&'[\0300-\036f]', '', 'g')), '[[:space:]]+'
    ) as term where term <> ''
  ), candidates as (
    select f.short_code, f.condition_local, f.condition_std, f.created_at,
      lower(regexp_replace(normalize(concat_ws(' ', f.short_code, f.condition_local,
        f.condition_std, f.notes, f.preparation->>'method', f.preparation->>'medium',
        (select string_agg(concat_ws(' ', plant->>'local_name', plant->>'botanical',
              plant->>'common_english', plant->>'part_used'), ' ')
         from jsonb_array_elements(case when jsonb_typeof(f.plants)='array'
            then f.plants else '[]'::jsonb end) plant)), NFD),
        U&'[\0300-\036f]', '', 'g')) as searchable
    from public.formulations f
    where f.practitioner_id = p_owner and f.status = 'active'
      and (p_from is null or f.created_at >= (p_from::timestamp at time zone 'UTC'))
      and (p_to is null or f.created_at < ((p_to + 1)::timestamp at time zone 'UTC'))
  )
  select c.short_code, c.condition_local, c.condition_std, c.created_at
  from candidates c
  where not exists (select 1 from terms t where strpos(c.searchable, t.term) = 0)
  order by c.created_at desc, c.short_code desc
  limit least(26, greatest(1,p_limit)) offset greatest(0,p_offset)
$$;
revoke all on function public.search_vault_formulations(uuid,text,date,date,integer,integer)
  from public, anon, authenticated;
grant execute on function public.search_vault_formulations(uuid,text,date,date,integer,integer)
  to service_role;
