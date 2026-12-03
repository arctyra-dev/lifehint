-- Add structure without classifying, rewriting or deleting any private source data.
alter table public.health_events
  add column factors jsonb not null default '[]' check(jsonb_typeof(factors)='array'),
  add column actions jsonb not null default '[]' check(jsonb_typeof(actions)='array'),
  add column revision integer not null default 1 check(revision>0),
  add column known_at timestamptz;
-- The existing observation is known by its persisted update time, not by migration time.
update public.health_events set known_at=updated_at where known_at is null;
alter table public.health_events alter column known_at set default clock_timestamp(),alter column known_at set not null;

create function private.audit_health_event_update() returns trigger language plpgsql set search_path='' as $$
declare previous jsonb:=to_jsonb(old); incoming jsonb:=to_jsonb(new);
begin
  if new.user_id<>old.user_id or new.id<>old.id then raise exception 'event ownership and identity are immutable' using errcode='42501'; end if;
  if (previous-'updated_at'-'known_at'-'revision')=(incoming-'updated_at'-'known_at'-'revision') then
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
create trigger health_events_revision before update on public.health_events for each row execute function private.audit_health_event_update();

-- Per-owner mutation receipts make a retry after a lost response deterministic.
-- Same-owner event reference prevents cross-account receipt attachment.
create table private.health_event_requests(
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  request_id uuid not null,
  event_id uuid not null,
  operation text not null check(operation in ('create','update')),
  input_hash text not null,
  response jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,request_id),
  foreign key(user_id,event_id) references public.health_events(user_id,id) on delete cascade
);
alter table private.health_event_requests enable row level security;
revoke all on private.health_event_requests from public,anon,authenticated;
-- Owner mutations run through the authenticated server route. Browser roles retain
-- read-only access on health_events; existing owner SELECT policy stays in force.

create table public.symptom_definitions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  code text not null check(length(code) between 1 and 100),
  label text not null check(length(label) between 1 and 120),
  source_clinical_record_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id,id),unique(user_id,code),
  foreign key(user_id,source_clinical_record_id) references public.clinical_records(user_id,id)
);
create unique index symptom_definitions_owner_label_idx on public.symptom_definitions(user_id,lower(btrim(label)));
alter table public.symptom_definitions enable row level security;
create policy owner_read on public.symptom_definitions for select to authenticated using(private.has_access(user_id));
revoke all on public.symptom_definitions from public,anon,authenticated;
grant select on public.symptom_definitions to authenticated;
