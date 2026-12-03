-- Optional owner preference only; never backfills dated observations.
alter table public.profiles
  add column default_sleeping_arrangement text,
  add constraint profiles_default_sleeping_arrangement_valid check (
    default_sleeping_arrangement is null or default_sleeping_arrangement in ('alone','shared_room','shared_bed')
  );

-- User-requested binary choices. Validation deliberately fails on any legacy
-- nonbinary value rather than rewriting or silently deleting a saved fact.
alter table public.profiles drop constraint profiles_biological_sex_valid;
alter table public.profiles add constraint profiles_biological_sex_valid
  check (biological_sex is null or biological_sex in ('female','male'));

comment on column public.profiles.default_sleeping_arrangement is 'Optional explicit preference for new current/future night drafts; never a historical observation.';
