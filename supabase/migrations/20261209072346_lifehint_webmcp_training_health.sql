alter table private.webmcp_preferences
  add column training_access text check (training_access in ('read', 'write')),
  add column health_access text check (health_access in ('read', 'write'));

alter table private.webmcp_activity add column result jsonb;

create table private.webmcp_health_proposals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  grant_id uuid not null,
  payload jsonb,
  preview jsonb,
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default (clock_timestamp() + interval '10 minutes'),
  resolved_at timestamptz,
  outcome text check (outcome in ('approved', 'rejected')),
  foreign key (user_id, grant_id) references private.webmcp_grants(user_id, id) on delete cascade,
  check ((outcome is null and resolved_at is null and payload is not null and preview is not null) or
    (outcome is not null and resolved_at is not null and payload is null and preview is null))
);
create index webmcp_health_proposals_pending on private.webmcp_health_proposals (user_id, created_at desc)
  where outcome is null;
alter table private.webmcp_health_proposals enable row level security;
revoke all on private.webmcp_health_proposals from public, anon, authenticated;
