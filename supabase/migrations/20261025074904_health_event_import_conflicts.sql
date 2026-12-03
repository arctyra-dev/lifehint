-- Imported observations and later owner corrections have separate identities.
alter table public.health_events
  add column manual_override boolean not null default false,
  add column source_baseline jsonb,
  add column import_conflict jsonb;

-- Freezing a source baseline alone is metadata, not a new health observation.
-- A new import conflict is meaningful and remains audited/revision protected.
create or replace function private.audit_health_event_update() returns trigger language plpgsql set search_path='' as $$
declare previous jsonb:=to_jsonb(old); incoming jsonb:=to_jsonb(new);
begin
  if new.user_id<>old.user_id or new.id<>old.id then raise exception 'event ownership and identity are immutable' using errcode='42501'; end if;
  if old.source->>'provider' is distinct from new.source->>'provider' or old.source->>'externalId' is distinct from new.source->>'externalId' then raise exception 'event source identity is immutable' using errcode='42501'; end if;
  if (previous-'updated_at'-'known_at'-'revision'-'manual_override'-'source_baseline')=(incoming-'updated_at'-'known_at'-'revision'-'manual_override'-'source_baseline') then
    new.revision:=old.revision; new.known_at:=old.known_at; new.updated_at:=old.updated_at;
    return new;
  end if;
  new.revision:=old.revision+1; new.known_at:=clock_timestamp(); new.updated_at:=new.known_at;
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at)
    values(old.user_id,'health_events',old.id,previous,to_jsonb(new),old.known_at,new.known_at);
  return new;
end;
$$;
revoke all on function private.audit_health_event_update() from public,anon,authenticated;

-- Existing manual edits preserved the imported source object, whereas a source
-- replacement changed its source knowledge metadata. Protect those audited
-- owner edits and freeze the source immediately before the first such edit.
-- This changes no event content, source, revision or known timestamp.
with frozen as (
  select e.user_id,e.id,coalesce(c.before_record,to_jsonb(e)) as original,c.before_record is not null as protected
  from public.health_events e
  left join lateral (
    select r.before_record from public.source_revisions r
    where r.user_id=e.user_id and r.record_table='health_events' and r.record_id=e.id
      and r.before_record->'source'=r.after_record->'source'
    order by r.known_at,r.id limit 1
  ) c on true
  where e.source->>'provider' in ('sheet','prototype')
)
update public.health_events e set manual_override=f.protected,source_baseline=jsonb_build_object(
  'type',f.original->'type','title',f.original->'title','startDate',f.original->'start_date','endDate',f.original->'end_date',
  'notes',f.original->'notes','symptoms',coalesce(f.original->'symptoms','[]'::jsonb),'factors',coalesce(f.original->'factors','[]'::jsonb),'actions',coalesce(f.original->'actions','[]'::jsonb)
) from frozen f where e.user_id=f.user_id and e.id=f.id;
