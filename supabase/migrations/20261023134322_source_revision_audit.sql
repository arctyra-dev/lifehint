create table public.source_revisions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  record_table text not null,
  record_id uuid not null,
  before_record jsonb not null,
  after_record jsonb not null,
  before_known_at timestamptz not null,
  known_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(),
  unique(user_id,id)
);
create index source_revisions_record_idx on public.source_revisions(user_id,record_table,record_id,known_at);
alter table public.source_revisions enable row level security;
create policy owner_read on public.source_revisions for select to authenticated using(private.has_access(user_id));
revoke all on public.source_revisions from anon,authenticated;
grant select on public.source_revisions to authenticated;

-- Rows reach this trigger only through privileged, ownership-scoped ingestion.
-- The owner ID comes from the persisted row, never from an API payload.
create function private.audit_source_revision() returns trigger language plpgsql set search_path='' as $$
declare
  previous jsonb := to_jsonb(old);
  incoming jsonb := to_jsonb(new);
  affected_date date;
begin
  if new.user_id<>old.user_id then raise exception 'source ownership is immutable' using errcode='42501'; end if;
  if (previous-'updated_at'-'imported_at'-'known_at')=(incoming-'updated_at'-'imported_at'-'known_at') then
    new.known_at:=old.known_at;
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
    where user_id=old.user_id and (affected_date is null or date between affected_date and affected_date+42);
  -- A changed event date can affect the old window too.
  if tg_table_name in ('daily_metrics','sleep_sessions') then
    affected_date:=coalesce(previous->>'date',previous->>'night_date')::date;
    update public.insight_snapshots set superseded=true where user_id=old.user_id and date between affected_date and affected_date+42;
  end if;
  return new;
end;
$$;
revoke all on function private.audit_source_revision() from public,anon,authenticated;
create trigger raw_records_revision before update on public.raw_records for each row execute function private.audit_source_revision();
create trigger daily_metrics_revision before update on public.daily_metrics for each row execute function private.audit_source_revision();
create trigger sleep_sessions_revision before update on public.sleep_sessions for each row execute function private.audit_source_revision();
create trigger activities_revision before update on public.activities for each row execute function private.audit_source_revision();
create trigger clinical_records_revision before update on public.clinical_records for each row execute function private.audit_source_revision();

alter table private.jobs add constraint jobs_connection_owner_fk foreign key(user_id,provider) references private.connections(user_id,provider);
