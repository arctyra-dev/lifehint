-- Explicit personal display groups. Existing clinical facts remain ungrouped.
create table public.lab_result_groups (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  name text not null check(length(btrim(name)) between 1 and 200),
  position integer not null check(position >= 0),
  revision integer not null default 1 check(revision > 0),
  created_at timestamptz not null default now(),
  known_at timestamptz not null default clock_timestamp(),
  unique(user_id,id)
);
alter table public.lab_result_groups enable row level security;
revoke all on public.lab_result_groups from anon,authenticated;
grant select on public.lab_result_groups to authenticated;
create policy owner_read on public.lab_result_groups for select to authenticated using(private.has_access(user_id));

alter table public.clinical_records add column lab_group_id uuid;
alter table public.clinical_records add constraint clinical_lab_group_owner
  foreign key(user_id,lab_group_id) references public.lab_result_groups(user_id,id);
alter table public.clinical_records add constraint clinical_lab_group_kind check(lab_group_id is null or kind='lab');
create index clinical_lab_group on public.clinical_records(user_id,lab_group_id) where lab_group_id is not null;

-- Group names/order share the application's immutable before/after audit format.
create function private.audit_lab_group_change() returns trigger language plpgsql set search_path='' as $$
begin
  if new.user_id<>old.user_id or new.id<>old.id or new.created_at<>old.created_at then
    raise exception 'lab group identity is immutable' using errcode='42501';
  end if;
  if new.name is not distinct from old.name and new.position is not distinct from old.position then return old; end if;
  new.revision:=old.revision+1;
  new.known_at:=clock_timestamp();
  insert into public.source_revisions(user_id,record_table,record_id,before_record,after_record,before_known_at,known_at)
    values(old.user_id,tg_table_name,old.id,to_jsonb(old),to_jsonb(new),old.known_at,new.known_at);
  return new;
end;
$$;
revoke all on function private.audit_lab_group_change() from public,anon,authenticated;
create trigger lab_group_revision before update on public.lab_result_groups
  for each row execute function private.audit_lab_group_change();
