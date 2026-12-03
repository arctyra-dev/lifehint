-- Programs organize immutable workout content. Program archival deliberately
-- leaves each child's own archived_at, revision and historical links unchanged.
create table public.workout_programs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 160),
  archived_at timestamptz,
  revision integer not null default 1 check(revision>0),
  known_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,id)
);
alter table public.workout_programs enable row level security;
create policy owner_read on public.workout_programs for select to authenticated using(private.has_access(user_id));
revoke all on public.workout_programs from anon,authenticated;
grant select on public.workout_programs to authenticated;

alter table public.workout_templates add column program_id uuid;
alter table public.workout_templates add constraint workout_templates_program_owner_fk
  foreign key(user_id,program_id) references public.workout_programs(user_id,id);
create index workout_templates_program_idx on public.workout_templates(user_id,program_id) where program_id is not null;

create or replace function private.audit_workout_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.user_id<>old.user_id or new.id<>old.id or new.created_at<>old.created_at then
    raise exception 'workout identity is immutable' using errcode='42501';
  end if;
  if tg_table_name='workout_templates' then
    if new.name<>old.name or new.exercises<>old.exercises then
      raise exception 'workout template content is immutable' using errcode='42501';
    end if;
    if new.archived_at is not distinct from old.archived_at and new.program_id is not distinct from old.program_id then return old; end if;
  elsif tg_table_name='workout_programs' then
    if new.name is not distinct from old.name and new.archived_at is not distinct from old.archived_at then return old; end if;
  else
    if new.activity_id<>old.activity_id then raise exception 'workout activity is immutable' using errcode='42501'; end if;
    if new.template_id is not distinct from old.template_id then return old; end if;
  end if;
  new.revision:=old.revision+1;
  new.known_at:=clock_timestamp(); new.updated_at:=new.known_at;
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at)
    values(old.user_id,tg_table_name,old.id,to_jsonb(old),to_jsonb(new),old.known_at,new.known_at);
  return new;
end;
$$;
revoke all on function private.audit_workout_change() from public,anon,authenticated;
create trigger workout_program_revision before update on public.workout_programs for each row execute function private.audit_workout_change();

create function private.check_workout_program() returns trigger language plpgsql set search_path='' as $$
declare program_archive timestamptz;
begin
  if new.program_id is not null and (tg_op='INSERT' or new.program_id is distinct from old.program_id) then
    -- The row lock serializes privileged assignments with program archival too.
    select archived_at into program_archive from public.workout_programs
      where user_id=new.user_id and id=new.program_id for share;
    if program_archive is not null then
      raise exception 'archived program cannot receive sessions' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_workout_program() from public,anon,authenticated;
create trigger workout_template_program before insert or update on public.workout_templates for each row execute function private.check_workout_program();

create or replace function private.check_activity_workout() returns trigger language plpgsql set search_path='' as $$
declare provider text; template_archive timestamptz; program_archive timestamptz; parent_id uuid;
begin
  select source_provider into provider from public.activities where user_id=new.user_id and id=new.activity_id;
  if provider is not null and provider<>'garmin' then raise exception 'only Garmin activities can be linked' using errcode='23514'; end if;
  if new.template_id is not null and (tg_op='INSERT' or new.template_id is distinct from old.template_id) then
    select archived_at,program_id into template_archive,parent_id from public.workout_templates
      where user_id=new.user_id and id=new.template_id for share;
    if parent_id is not null then
      select archived_at into program_archive from public.workout_programs
        where user_id=new.user_id and id=parent_id for share;
    end if;
    if template_archive is not null or program_archive is not null then
      raise exception 'archived template or program cannot receive new links' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_activity_workout() from public,anon,authenticated;
