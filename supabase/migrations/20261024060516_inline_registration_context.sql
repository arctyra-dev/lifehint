-- Freeze interpretation context without modifying source records or snapshot JSON.
alter table public.profiles add column default_place_id uuid;
alter table public.profiles add constraint profiles_owned_default_place
  foreign key(user_id,default_place_id) references public.places(user_id,id)
  on delete set null (default_place_id);
alter table public.places add column geocoding jsonb;
alter table public.place_versions add constraint place_versions_owned_place_version unique(user_id,place_id,id);
alter table public.daily_entries add constraint entries_owned_place_version
  foreign key(user_id,place_id,place_version_id) references public.place_versions(user_id,place_id,id);

alter table public.daily_entries add column local_time_zone text;
alter table public.daily_entries add column time_zone_source text
  check(time_zone_source in ('place','profile','legacy_fallback'));
update public.daily_entries e set
  local_time_zone=coalesce(v.data->>'timeZone',p.time_zone),
  time_zone_source=case when v.data->>'timeZone' is not null then 'place' else 'legacy_fallback' end
from public.profiles p left join public.place_versions v on v.user_id=p.user_id
where p.user_id=e.user_id and v.id=e.place_version_id;
update public.daily_entries e set local_time_zone=p.time_zone,time_zone_source='legacy_fallback'
from public.profiles p where p.user_id=e.user_id and e.local_time_zone is null;

alter table public.entry_revisions add column snapshot_time_zone text;
alter table public.entry_revisions add column snapshot_time_zone_source text;
alter table public.entry_revisions add column prior_time_zone text;
alter table public.entry_revisions add column prior_time_zone_source text;
update public.entry_revisions r set
  snapshot_time_zone=coalesce((select v.data->>'timeZone' from public.place_versions v where v.user_id=r.user_id and v.id::text=r.snapshot->>'placeVersionId'),p.time_zone),
  snapshot_time_zone_source=case when exists(select 1 from public.place_versions v where v.user_id=r.user_id and v.id::text=r.snapshot->>'placeVersionId' and v.data->>'timeZone' is not null) then 'place' else 'legacy_fallback' end,
  prior_time_zone=case when r.prior_snapshot is null then null else coalesce((select v.data->>'timeZone' from public.place_versions v where v.user_id=r.user_id and v.id::text=r.prior_snapshot->>'placeVersionId'),p.time_zone) end,
  prior_time_zone_source=case when r.prior_snapshot is null then null when exists(select 1 from public.place_versions v where v.user_id=r.user_id and v.id::text=r.prior_snapshot->>'placeVersionId' and v.data->>'timeZone' is not null) then 'place' else 'legacy_fallback' end
from public.profiles p where p.user_id=r.user_id;

-- Imports and trusted existing writers also receive frozen context at insertion.
create function private.freeze_entry_time_zone() returns trigger language plpgsql
set search_path='' as $$
begin
  if new.local_time_zone is null then
    select coalesce(v.data->>'timeZone',p.time_zone),case when v.data->>'timeZone' is null then 'profile' else 'place' end
      into new.local_time_zone,new.time_zone_source
      from public.profiles p left join public.place_versions v on v.user_id=p.user_id and v.id=new.place_version_id
      where p.user_id=new.user_id;
  end if;
  return new;
end $$;
create trigger freeze_entry_time_zone before insert on public.daily_entries
for each row execute function private.freeze_entry_time_zone();
alter table public.daily_entries alter column local_time_zone set not null;
alter table public.daily_entries alter column time_zone_source set not null;
alter table public.captures add column context_place_id uuid;
alter table public.captures add column context_place_version_id uuid;
alter table public.captures add column context_time_zone text;
alter table public.captures add constraint captures_owned_context_place
  foreign key(user_id,context_place_id) references public.places(user_id,id);
alter table public.captures add constraint captures_owned_context_version
  foreign key(user_id,context_place_id,context_place_version_id) references public.place_versions(user_id,place_id,id);
