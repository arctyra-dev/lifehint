create table private.webmcp_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  session_id uuid not null,
  access text not null check (access in ('read', 'journal')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  unique (user_id, id)
);
create unique index webmcp_one_grant_per_session
  on private.webmcp_grants (user_id, session_id) where revoked_at is null;

create table private.webmcp_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  grant_id uuid not null,
  tool text not null,
  request_id uuid,
  input_hash text,
  entry_id uuid,
  revision integer,
  date date,
  kind text,
  created_at timestamptz not null default now(),
  foreign key (user_id, grant_id) references private.webmcp_grants(user_id, id) on delete cascade,
  foreign key (user_id, entry_id) references public.daily_entries(user_id, id) on delete cascade,
  unique (user_id, request_id),
  check ((entry_id is null and revision is null and date is null and kind is null) or
    (entry_id is not null and revision > 0 and date is not null and kind in ('day', 'night')))
);
create index webmcp_activity_recent on private.webmcp_activity (user_id, created_at desc);
alter table private.webmcp_grants enable row level security;
alter table private.webmcp_activity enable row level security;
revoke all on private.webmcp_grants, private.webmcp_activity from public, anon, authenticated;
