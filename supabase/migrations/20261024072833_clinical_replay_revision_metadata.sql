-- Preserve metadata-only replay semantics for optimistic clinical revisions.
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
