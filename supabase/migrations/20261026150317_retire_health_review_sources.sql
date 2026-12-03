-- Minimal owner-scoped source identities prevent user-requested retired copies
-- from being recreated by a later private import. No clinical payload is kept.
create table private.clinical_source_retirements (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  source_provider text not null,
  external_id text not null,
  retired_at timestamptz not null default clock_timestamp(),
  primary key(user_id, source_provider, external_id)
);
alter table private.clinical_source_retirements enable row level security;
revoke all on private.clinical_source_retirements from public, anon, authenticated;
