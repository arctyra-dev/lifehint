-- Independent user-recorded actual values; migration creates no performance rows.
create table public.workout_executions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  template_id uuid not null,
  version_id uuid not null,
  observed_at timestamptz not null,
  time_zone text not null,
  local_date date not null,
  notes text not null default '' check(length(notes)<=4000),
  exercises jsonb not null default '[]' check(jsonb_typeof(exercises)='array' and jsonb_array_length(exercises)<=80),
  deleted_at timestamptz,
  revision integer not null default 1 check(revision>0),
  association_revision integer not null default 0 check(association_revision>=0),
  known_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,id),unique(user_id,template_id,version_id,id),
  foreign key(user_id,template_id,version_id) references public.workout_versions(user_id,template_id,id)
);
create index workout_executions_history_idx on public.workout_executions(user_id,template_id,observed_at desc,id desc) where deleted_at is null;
alter table public.workout_executions enable row level security;
create policy owner_read on public.workout_executions for select to authenticated using(private.has_access(user_id));
revoke all on public.workout_executions from anon,authenticated;
grant select on public.workout_executions to authenticated;

create function private.check_workout_execution() returns trigger language plpgsql set search_path='' as $$
declare plan jsonb; item jsonb; step jsonb; indexes integer[]:='{}'; idx integer; field text;
begin
  if tg_op='UPDATE' and (new.id<>old.id or new.user_id<>old.user_id or new.template_id<>old.template_id or new.version_id<>old.version_id or new.created_at<>old.created_at) then
    raise exception 'execution identity and reference are immutable' using errcode='42501';
  end if;
  if tg_op='UPDATE' and old.deleted_at is not null then raise exception 'deleted execution is immutable' using errcode='42501'; end if;
  if new.observed_at>clock_timestamp() then raise exception 'future execution' using errcode='23514'; end if;
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=new.time_zone) then raise exception 'invalid execution time zone' using errcode='23514'; end if;
  new.local_date:=(new.observed_at at time zone new.time_zone)::date;
  select exercises into plan from public.workout_versions where user_id=new.user_id and template_id=new.template_id and id=new.version_id;
  if tg_op='INSERT' and exists(select 1 from public.workout_templates t left join public.workout_programs p on p.user_id=t.user_id and p.id=t.program_id where t.user_id=new.user_id and t.id=new.template_id and (t.archived_at is not null or p.archived_at is not null)) then raise exception 'archived workout cannot receive executions' using errcode='23514'; end if;
  for item in select value from jsonb_array_elements(new.exercises) loop
    if jsonb_typeof(item)<>'object' or jsonb_typeof(item->'exerciseIndex')<>'number' or (item->>'exerciseIndex')::numeric<>trunc((item->>'exerciseIndex')::numeric) then raise exception 'invalid exercise index' using errcode='23514'; end if;
    idx:=(item->>'exerciseIndex')::integer;
    if idx is null or idx<0 or idx>=jsonb_array_length(plan) or idx=any(indexes) then raise exception 'invalid or duplicate exercise index' using errcode='23514'; end if;
    indexes:=array_append(indexes,idx);
    for field in select jsonb_object_keys(item) loop
      if field not in ('exerciseIndex','weightKg','sets','repetitions','repetitionMode','durationSeconds','dropset') then raise exception 'unknown actual field' using errcode='23514'; end if;
      if field in ('weightKg','sets','repetitions','durationSeconds') then
        if jsonb_typeof(item->field)<>'number' or (item->>field)::numeric<0 or (item->>field)::numeric>(case field when 'weightKg' then 1000 when 'sets' then 30 when 'repetitions' then 200 else 14400 end) or (field<>'weightKg' and (item->>field)::numeric<>trunc((item->>field)::numeric)) then raise exception 'invalid actual number' using errcode='23514'; end if;
      end if;
    end loop;
    if item ? 'repetitionMode' and (item->>'repetitionMode' is distinct from 'to_failure' or item ? 'repetitions') then raise exception 'invalid repetition mode' using errcode='23514'; end if;
    if item ? 'dropset' then
      if jsonb_typeof(item->'dropset')<>'object' or (item->'dropset')-'steps'<>'{}' or jsonb_typeof(item->'dropset'->'steps') is distinct from 'array' or jsonb_array_length(item->'dropset'->'steps') not between 1 and 10 then raise exception 'invalid dropset' using errcode='23514'; end if;
      for step in select value from jsonb_array_elements(item->'dropset'->'steps') loop
        if jsonb_typeof(step)<>'object' or step-'weightKg'-'repetitions'<>'{}' then raise exception 'invalid dropset step' using errcode='23514'; end if;
        for field in select jsonb_object_keys(step) loop
          if jsonb_typeof(step->field)<>'number' or (step->>field)::numeric<0 or (step->>field)::numeric>(case field when 'weightKg' then 1000 else 200 end) or (field='repetitions' and (step->>field)::numeric<>trunc((step->>field)::numeric)) then raise exception 'invalid dropset actual number' using errcode='23514'; end if;
        end loop;
      end loop;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function private.check_workout_execution() from public,anon,authenticated;
create trigger workout_execution_check before insert or update on public.workout_executions for each row execute function private.check_workout_execution();
create function private.audit_workout_execution() returns trigger language plpgsql set search_path='' as $$
begin
  if (new.observed_at,new.time_zone,new.notes,new.exercises,new.deleted_at,new.association_revision) is not distinct from (old.observed_at,old.time_zone,old.notes,old.exercises,old.deleted_at,old.association_revision) then return old; end if;
  new.revision:=old.revision+1;new.known_at:=clock_timestamp();new.updated_at:=new.known_at;
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at) values(old.user_id,'workout_executions',old.id,to_jsonb(old),to_jsonb(new),old.known_at,new.known_at);
  return new;
end;
$$;
revoke all on function private.audit_workout_execution() from public,anon,authenticated;
create trigger workout_execution_revision before update on public.workout_executions for each row execute function private.audit_workout_execution();

alter table public.activity_workout_links add column execution_id uuid;
alter table public.activity_workout_links add constraint activity_workout_execution_reference foreign key(user_id,template_id,version_id,execution_id) references public.workout_executions(user_id,template_id,version_id,id);
alter table public.activity_workout_links add constraint activity_workout_execution_requires_version check(execution_id is null or (template_id is not null and version_id is not null));
create unique index activity_workout_one_execution_idx on public.activity_workout_links(user_id,execution_id) where execution_id is not null;
create function private.check_activity_workout_execution() returns trigger language plpgsql set search_path='' as $$
begin
  if new.execution_id is not null and exists(select 1 from public.workout_executions where user_id=new.user_id and id=new.execution_id and deleted_at is not null) then raise exception 'deleted execution cannot be linked' using errcode='23514'; end if;
  return new;
end;
$$;
revoke all on function private.check_activity_workout_execution() from public,anon,authenticated;
create trigger activity_workout_execution_check before insert or update on public.activity_workout_links for each row execute function private.check_activity_workout_execution();
