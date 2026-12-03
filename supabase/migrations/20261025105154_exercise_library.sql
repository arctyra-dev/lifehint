-- Generic shared definitions are intentionally nonpersonal. No contributor identity
-- is stored here. Creation receipts remain in private.request_receipts (owner RLS).
create table public.exercises (
  id uuid primary key default gen_random_uuid(),
  name text not null check(length(btrim(name)) between 1 and 160),
  normalized_name text not null check(length(normalized_name)>0),
  source text not null check(source in ('repdb','community')),
  source_id text,
  definition jsonb not null check(jsonb_typeof(definition)='object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((source='repdb' and source_id is not null) or (source='community' and source_id is null))
);
create unique index exercises_source_identity on public.exercises(source,source_id) where source_id is not null;
create unique index exercises_community_name on public.exercises(normalized_name) where source='community';
create index exercises_name_order on public.exercises(name,id);
alter table public.exercises enable row level security;
-- Only the authenticated application server may project bounded results. There
-- is deliberately no direct PostgREST read policy or browser grant.
revoke all on public.exercises from public,anon,authenticated;

create table private.exercise_sources (
  exercise_id uuid primary key references public.exercises(id) on delete cascade,
  schema_version integer not null check(schema_version=3),
  snapshot_hash text not null check(snapshot_hash ~ '^[a-f0-9]{64}$'),
  retrieved_at timestamptz not null,
  imported_at timestamptz not null default clock_timestamp(),
  raw_record jsonb not null check(jsonb_typeof(raw_record)='object'),
  source_metadata jsonb not null check(jsonb_typeof(source_metadata)='object'),
  license jsonb not null check(jsonb_typeof(license)='object')
);
alter table private.exercise_sources enable row level security;
revoke all on private.exercise_sources from public,anon,authenticated;

comment on table public.exercises is 'Intentionally shared generic exercise definitions; no contributor identity. Community definitions survive account deletion.';
comment on table private.exercise_sources is 'Operator-ingested raw RepDB records and provenance; never an application API projection or account export.';
