-- Explicit night context only. NULL means unanswered; no historical values are inferred.
alter table public.daily_entries
  add column sleeping_arrangement text,
  add constraint daily_entries_sleeping_arrangement_values
    check (sleeping_arrangement in ('alone', 'shared_room', 'shared_bed')),
  add constraint daily_entries_sleeping_arrangement_night_only
    check (kind = 'night' or sleeping_arrangement is null);
