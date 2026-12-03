-- Add metadata without reclassifying or changing any existing private content.
alter table public.clinical_records
  add column revision integer not null default 1 check(revision > 0),
  add column subtype text,
  add column needs_review boolean not null default false,
  add column manual_override boolean not null default false,
  add column import_conflict jsonb;
alter table public.clinical_records add constraint clinical_subtype_compatible check (
  subtype is null or (kind='regimen' and subtype in ('medication','supplement')) or
  (kind='preference' and subtype in ('food','training'))
);

-- This runs before the existing source revision audit, so its snapshots include
-- the optimistic revision. No second history table is introduced.
create or replace function private.prepare_clinical_revision() returns trigger language plpgsql set search_path='' as $$
begin
  if new.user_id <> old.user_id or new.source_provider <> old.source_provider or new.external_id <> old.external_id
     or (new.data#>'{source,provider}') is distinct from (old.data#>'{source,provider}')
     or (new.data#>'{source,externalId}') is distinct from (old.data#>'{source,externalId}') then
    raise exception 'clinical source identity is immutable' using errcode='42501';
  end if;
  if ((to_jsonb(new)-'revision'-'known_at'-'updated_at') #-'{data,source,knownAt}' #-'{data,source,importedAt}')
     is distinct from ((to_jsonb(old)-'revision'-'known_at'-'updated_at') #-'{data,source,knownAt}' #-'{data,source,importedAt}') then
    new.revision := old.revision+1;
    new.updated_at := clock_timestamp();
  else
    new.revision := old.revision;
  end if;
  return new;
end;
$$;
revoke all on function private.prepare_clinical_revision() from public,anon,authenticated;
create trigger clinical_records_00_revision before update on public.clinical_records for each row execute function private.prepare_clinical_revision();

-- Browser credentials retain read access only. Authenticated writes go through
-- the existing session-checked, owner-scoped server service.
