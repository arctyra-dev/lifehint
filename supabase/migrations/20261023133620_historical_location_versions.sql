-- Freeze the location used by each entry. Existing unknown historical locations
-- remain unknown instead of being assigned today's coordinates.
alter table public.daily_entries add column place_version_id uuid;
alter table public.daily_entries add constraint daily_entries_place_version_owner_fk
  foreign key(user_id,place_version_id) references public.place_versions(user_id,id);
create index daily_entries_place_version_idx on public.daily_entries(user_id,place_version_id);
