-- Personal display ordering is separate from immutable training content.
create table public.workout_program_positions (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  program_id uuid not null,
  position integer not null check(position >= 0),
  created_at timestamptz not null default now(),
  known_at timestamptz not null default clock_timestamp(),
  primary key(user_id, program_id),
  foreign key(user_id, program_id) references public.workout_programs(user_id, id) on delete cascade
);
alter table public.workout_program_positions enable row level security;
revoke all on public.workout_program_positions from anon, authenticated;
grant select on public.workout_program_positions to authenticated;
create policy owner_read on public.workout_program_positions for select to authenticated
  using(private.has_access(user_id));
