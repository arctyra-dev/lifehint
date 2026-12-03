-- Raw and clinical source revisions remain audited. Only normalized dated inputs invalidate baseline snapshots; owned ingestion schedules replacements for actual input changes.
-- Re-fetch metadata is not a revised observation. Preserve first known/imported
-- timestamps when the meaningful source payload is unchanged.
create or replace function private.audit_source_revision() returns trigger language plpgsql set search_path='' as $$
declare
  previous jsonb := to_jsonb(old);
  incoming jsonb := to_jsonb(new);
  previous_value jsonb;
  incoming_value jsonb;
  affected_date date;
begin
  if new.user_id<>old.user_id then raise exception 'source ownership is immutable' using errcode='42501'; end if;
  previous_value:=(previous-'updated_at'-'imported_at'-'known_at')
    #-'{source,importedAt}' #-'{source,knownAt}'
    #-'{data,source,importedAt}' #-'{data,source,knownAt}';
  incoming_value:=(incoming-'updated_at'-'imported_at'-'known_at')
    #-'{source,importedAt}' #-'{source,knownAt}'
    #-'{data,source,importedAt}' #-'{data,source,knownAt}';
  if previous_value=incoming_value then
    new.known_at:=old.known_at;
    new.updated_at:=old.updated_at;
    if previous ? 'imported_at' then new.imported_at:=old.imported_at; end if;
    if previous ? 'source' then new.source:=old.source; end if;
    if previous#>'{data,source}' is not null then
      new.data:=jsonb_set(new.data,'{source}',previous#>'{data,source}');
    end if;
    return new;
  end if;
  new.known_at:=clock_timestamp();
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at)
    values(old.user_id,tg_table_name,old.id,previous,to_jsonb(new),old.known_at,new.known_at);
  if tg_table_name='daily_metrics' then affected_date:=(incoming->>'date')::date;
  elsif tg_table_name='sleep_sessions' then affected_date:=(incoming->>'night_date')::date;
  elsif tg_table_name='activities' then affected_date:=(new.start_at at time zone new.local_time_zone)::date;
  end if;
  update public.insight_snapshots set superseded=true
    where user_id=old.user_id and affected_date is not null and date between affected_date and affected_date+42;
  if tg_table_name in ('daily_metrics','sleep_sessions') then
    affected_date:=coalesce(previous->>'date',previous->>'night_date')::date;
    update public.insight_snapshots set superseded=true where user_id=old.user_id and date between affected_date and affected_date+42;
  elsif tg_table_name='activities' then
    affected_date:=(old.start_at at time zone old.local_time_zone)::date;
    update public.insight_snapshots set superseded=true where user_id=old.user_id and date between affected_date and affected_date+42;
  end if;
  return new;
end;
$$;
revoke all on function private.audit_source_revision() from public,anon,authenticated;

