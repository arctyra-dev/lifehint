create table public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 160),
  exercises jsonb not null check(jsonb_typeof(exercises)='array' and jsonb_array_length(exercises) between 1 and 80),
  archived_at timestamptz,
  revision integer not null default 1 check(revision>0),
  known_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,id)
);
create table public.activity_workout_links (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  activity_id uuid not null, template_id uuid,
  revision integer not null default 1 check(revision>0),
  known_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique(user_id,id), unique(user_id,activity_id),
  foreign key(user_id,activity_id) references public.activities(user_id,id) on delete cascade,
  foreign key(user_id,template_id) references public.workout_templates(user_id,id)
);
create index activity_workout_links_template_idx on public.activity_workout_links(user_id,template_id) where template_id is not null;
alter table public.workout_templates enable row level security;
alter table public.activity_workout_links enable row level security;
create policy owner_read on public.workout_templates for select to authenticated using(private.has_access(user_id));
create policy owner_read on public.activity_workout_links for select to authenticated using(private.has_access(user_id));
revoke all on public.workout_templates,public.activity_workout_links from anon,authenticated;
grant select on public.workout_templates,public.activity_workout_links to authenticated;

-- Keep workout metadata outside the source-observation audit: this feature does
-- not become an input to old or new health insight snapshots.
create function private.audit_workout_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.user_id<>old.user_id or new.id<>old.id or new.created_at<>old.created_at then
    raise exception 'workout identity is immutable' using errcode='42501';
  end if;
  if tg_table_name='workout_templates' then
    if new.name<>old.name or new.exercises<>old.exercises then
      raise exception 'workout template content is immutable' using errcode='42501';
    end if;
    if new.archived_at is not distinct from old.archived_at then return old; end if;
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
create trigger workout_template_revision before update on public.workout_templates for each row execute function private.audit_workout_change();
create trigger activity_workout_link_revision before update on public.activity_workout_links for each row execute function private.audit_workout_change();

-- Composite foreign keys enforce ownership. These additional checks enforce
-- source type and archive semantics even for privileged application writes.
create function private.check_activity_workout() returns trigger language plpgsql set search_path='' as $$
declare provider text;
begin
  select source_provider into provider from public.activities where user_id=new.user_id and id=new.activity_id;
  if provider is not null and provider<>'garmin' then raise exception 'only Garmin activities can be linked' using errcode='23514'; end if;
  if new.template_id is not null and (tg_op='INSERT' or new.template_id is distinct from old.template_id) then
    if exists(select 1 from public.workout_templates where user_id=new.user_id and id=new.template_id and archived_at is not null) then
      raise exception 'archived template cannot receive new links' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.check_activity_workout() from public,anon,authenticated;
create trigger activity_workout_source before insert or update on public.activity_workout_links for each row execute function private.check_activity_workout();
