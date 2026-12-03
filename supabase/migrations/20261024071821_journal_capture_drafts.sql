-- Legacy captures retain profile-controlled auto-save; explicit draft mode never auto-saves.
alter table public.captures add column mode text not null default 'legacy'
  check (mode in ('legacy','draft','auto'));
