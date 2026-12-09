create table private.webmcp_preferences (
  user_id uuid primary key references public.profiles(user_id) on delete cascade,
  access text not null check (access in ('read', 'journal')),
  updated_at timestamptz not null default now()
);
alter table private.webmcp_preferences enable row level security;
revoke all on private.webmcp_preferences from public, anon, authenticated;
