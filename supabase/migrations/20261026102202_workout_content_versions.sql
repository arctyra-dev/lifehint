-- Original template JSON and import evidence remain untouched. Version one
-- describes the state known now; it makes no assertion about past performance.
create table public.workout_versions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 template_id uuid not null, version integer not null check(version>0),
 name text not null check(length(btrim(name)) between 1 and 160),
 exercises jsonb not null check(jsonb_typeof(exercises)='array' and jsonb_array_length(exercises) between 1 and 80),
 format jsonb, exercise_order integer[], origin text not null,
 known_at timestamptz not null default clock_timestamp(), created_at timestamptz not null default now(),
 unique(user_id,id), unique(user_id,template_id,id), unique(user_id,template_id,version),
 foreign key(user_id,template_id) references public.workout_templates(user_id,id) on delete cascade,
 check(private.valid_workout_exercise_order(exercise_order,exercises))
);
alter table public.workout_templates add column current_version_id uuid;
alter table public.workout_templates add constraint workout_templates_current_version_fk foreign key(user_id,id,current_version_id) references public.workout_versions(user_id,template_id,id) deferrable initially deferred;

create table public.workout_program_versions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 program_id uuid not null, version integer not null check(version>0), name text not null,
 origin text not null default 'changed', known_at timestamptz not null default clock_timestamp(), created_at timestamptz not null default now(),
 unique(user_id,id), unique(user_id,program_id,version),
 foreign key(user_id,program_id) references public.workout_programs(user_id,id) on delete cascade
);
create table public.workout_program_version_members (
 user_id uuid not null, program_version_id uuid not null, template_id uuid not null, version_id uuid not null,
 primary key(user_id,program_version_id,template_id),
 foreign key(user_id,program_version_id) references public.workout_program_versions(user_id,id) on delete cascade,
 foreign key(user_id,template_id,version_id) references public.workout_versions(user_id,template_id,id) deferrable initially deferred
);
alter table public.workout_versions enable row level security;
alter table public.workout_program_versions enable row level security;
alter table public.workout_program_version_members enable row level security;
create policy owner_read on public.workout_versions for select to authenticated using(private.has_access(user_id));
create policy owner_read on public.workout_program_versions for select to authenticated using(private.has_access(user_id));
create policy owner_read on public.workout_program_version_members for select to authenticated using(private.has_access(user_id));
revoke all on public.workout_versions,public.workout_program_versions,public.workout_program_version_members from anon,authenticated;
grant select on public.workout_versions,public.workout_program_versions,public.workout_program_version_members to authenticated;

create function private.guard_workout_snapshot() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' and pg_trigger_depth()>1 and not exists(select 1 from public.profiles where user_id=old.user_id) then return old; end if;
 raise exception 'workout snapshots are immutable' using errcode='42501';
end;
$$;
revoke all on function private.guard_workout_snapshot() from public,anon,authenticated;
create trigger immutable_snapshot before update or delete on public.workout_versions for each row execute function private.guard_workout_snapshot();
create trigger immutable_snapshot before update or delete on public.workout_program_versions for each row execute function private.guard_workout_snapshot();
create trigger immutable_snapshot before update or delete on public.workout_program_version_members for each row execute function private.guard_workout_snapshot();

-- Suppress the existing metadata audit during this one-time pointer backfill.
alter table public.workout_templates disable trigger workout_template_revision;
insert into public.workout_versions(user_id,template_id,version,name,exercises,format,exercise_order,origin)
 select user_id,id,1,name,exercises,format,exercise_order,'migration_snapshot' from public.workout_templates;
update public.workout_templates t set current_version_id=v.id from public.workout_versions v where v.user_id=t.user_id and v.template_id=t.id;
-- Flush the deferred FK events before ALTER TABLE touches a populated table.
set constraints public.workout_templates_current_version_fk immediate;
alter table public.workout_templates enable trigger workout_template_revision;
set constraints public.workout_templates_current_version_fk deferred;

alter table public.activity_workout_links add column version_id uuid;
alter table public.activity_workout_links add column version_origin text;
alter table public.activity_workout_links add constraint activity_workout_links_version_fk foreign key(user_id,template_id,version_id) references public.workout_versions(user_id,template_id,id) deferrable initially deferred;
alter table public.activity_workout_links disable trigger activity_workout_link_revision;
update public.activity_workout_links l set version_id=t.current_version_id,version_origin='migration_snapshot' from public.workout_templates t where t.user_id=l.user_id and t.id=l.template_id;
set constraints public.activity_workout_links_version_fk immediate;
alter table public.activity_workout_links enable trigger activity_workout_link_revision;
set constraints public.activity_workout_links_version_fk deferred;
alter table public.activity_workout_links add constraint activity_workout_links_version_presence check((template_id is null and version_id is null and version_origin is null) or (template_id is not null and version_id is not null and version_origin is not null));

create or replace function private.check_activity_workout() returns trigger language plpgsql set search_path='' as $$
declare provider text; template_archive timestamptz; program_archive timestamptz; parent_id uuid;
begin
 select source_provider into provider from public.activities where user_id=new.user_id and id=new.activity_id;
 if provider is not null and provider<>'garmin' then raise exception 'only Garmin activities can be linked' using errcode='23514'; end if;
 if new.template_id is not null and (tg_op='INSERT' or new.template_id is distinct from old.template_id or new.version_id is distinct from old.version_id) then
  select archived_at,program_id into template_archive,parent_id from public.workout_templates where user_id=new.user_id and id=new.template_id for share;
  if parent_id is not null then select archived_at into program_archive from public.workout_programs where user_id=new.user_id and id=parent_id for share; end if;
  if template_archive is not null or program_archive is not null then raise exception 'archived template or program cannot receive new links' using errcode='23514'; end if;
 end if;
 return new;
end;
$$;

create or replace function private.audit_workout_change() returns trigger language plpgsql set search_path='' as $$
begin
 if new.user_id<>old.user_id or new.id<>old.id or new.created_at<>old.created_at then raise exception 'workout identity is immutable' using errcode='42501'; end if;
 if tg_table_name='workout_templates' then
  if new.name<>old.name or new.exercises<>old.exercises or new.format is distinct from old.format then raise exception 'workout template original content is immutable' using errcode='42501'; end if;
  if new.archived_at is not distinct from old.archived_at and new.program_id is not distinct from old.program_id and new.exercise_order is not distinct from old.exercise_order and new.current_version_id is not distinct from old.current_version_id then return old; end if;
  if old.current_version_id is null and new.current_version_id is not null then return new; end if;
 elsif tg_table_name='workout_programs' then
  if new.name is not distinct from old.name and new.archived_at is not distinct from old.archived_at then return old; end if;
 else
  if new.activity_id<>old.activity_id then raise exception 'workout activity is immutable' using errcode='42501'; end if;
  if new.template_id is not distinct from old.template_id and new.version_id is not distinct from old.version_id and new.version_origin is not distinct from old.version_origin and to_jsonb(new)->'execution_id' is not distinct from to_jsonb(old)->'execution_id' then return old; end if;
 end if;
 new.revision:=old.revision+1; new.known_at:=clock_timestamp(); new.updated_at:=new.known_at;
 insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at) values(old.user_id,tg_table_name,old.id,to_jsonb(old),to_jsonb(new),old.known_at,new.known_at);
 return new;
end;
$$;

create function private.snapshot_workout_program(owner_id uuid,parent_id uuid,snapshot_origin text default 'changed') returns void language plpgsql set search_path='' as $$
declare snapshot_id uuid; parent_name text; next_version integer;
begin
 if parent_id is null then return; end if;
 select name into parent_name from public.workout_programs where user_id=owner_id and id=parent_id for update;
 if not found then return; end if;
 select coalesce(max(version),0)+1 into next_version from public.workout_program_versions where user_id=owner_id and program_id=parent_id;
 insert into public.workout_program_versions(user_id,program_id,version,name,origin) values(owner_id,parent_id,next_version,parent_name,snapshot_origin) returning id into snapshot_id;
 insert into public.workout_program_version_members(user_id,program_version_id,template_id,version_id) select owner_id,snapshot_id,id,current_version_id from public.workout_templates where user_id=owner_id and program_id=parent_id and current_version_id is not null;
end;
$$;
revoke all on function private.snapshot_workout_program(uuid,uuid,text) from public,anon,authenticated;
select private.snapshot_workout_program(user_id,id,'migration_snapshot') from public.workout_programs;

create function private.after_workout_snapshot_change() returns trigger language plpgsql set search_path='' as $$
declare snapshot_id uuid;
begin
 if tg_table_name='workout_programs' then
  if tg_op='INSERT' or new.name is distinct from old.name then perform private.snapshot_workout_program(new.user_id,new.id,'changed'); end if;
 elsif tg_op='INSERT' then
  insert into public.workout_versions(user_id,template_id,version,name,exercises,format,exercise_order,origin) values(new.user_id,new.id,1,new.name,new.exercises,new.format,new.exercise_order,'created') returning id into snapshot_id;
  update public.workout_templates set current_version_id=snapshot_id where user_id=new.user_id and id=new.id;
 elsif new.current_version_id is distinct from old.current_version_id or new.program_id is distinct from old.program_id then
  if old.program_id is not null and old.program_id is distinct from new.program_id then perform private.snapshot_workout_program(new.user_id,old.program_id); end if;
  perform private.snapshot_workout_program(new.user_id,new.program_id);
 end if;
 return new;
end;
$$;
revoke all on function private.after_workout_snapshot_change() from public,anon,authenticated;
create trigger workout_bootstrap_snapshot after insert or update on public.workout_templates for each row execute function private.after_workout_snapshot_change();
create trigger workout_program_snapshot after insert or update on public.workout_programs for each row execute function private.after_workout_snapshot_change();
