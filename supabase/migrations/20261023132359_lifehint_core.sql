create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create extension if not exists pgmq;
create extension if not exists supabase_vault with schema vault;
select pgmq.create('lifehint_jobs');
revoke all on schema pgmq from public, anon, authenticated;

create table public.profiles (
 user_id uuid primary key references auth.users(id) on delete cascade,
 id uuid generated always as (user_id) stored unique,
 display_name text not null default '', time_zone text not null default 'Europe/Oslo',
 is_demo boolean not null default false, ai_consent boolean not null default false,
 auto_log boolean not null default false, account_generation integer not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id)
);
-- Access to personal rows requires a still-live auth session and actual factor state.
create function private.has_access(owner_id uuid) returns boolean language sql stable security definer set search_path='' as $$
 select owner_id=auth.uid()
 and exists(select 1 from auth.sessions s where s.user_id=owner_id and s.id::text=auth.jwt()->>'session_id')
 and (not exists(select 1 from auth.mfa_factors f where f.user_id=owner_id and f.status='verified')
      or auth.jwt()->>'aal'='aal2');
$$;
revoke all on function private.has_access(uuid) from public,anon;
grant usage on schema private to authenticated;
grant execute on function private.has_access(uuid) to authenticated;
create table public.places (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 name text not null, latitude double precision check(latitude between -90 and 90), longitude double precision check(longitude between -180 and 180),
 time_zone text not null, favorite boolean not null default true, archived boolean not null default false, version integer not null default 1,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(user_id,id)
);
create table public.place_versions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 place_id uuid not null, version integer not null, data jsonb not null, created_at timestamptz not null default now(),
 unique(user_id,id),unique(user_id,place_id,version), foreign key(user_id,place_id) references public.places(user_id,id) on delete cascade
);
create table public.daily_entries (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 date date not null, kind text not null check(kind in ('day','night')), revision integer not null default 1 check(revision>0),
 energy integer check(energy between 1 and 5), quality integer check(quality between 1 and 5), note text not null default '',
 factors jsonb not null default '[]', symptoms jsonb not null default '[]', place_id uuid,
 remembered_later boolean not null default false, source jsonb not null default '{"provider":"manual"}',
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id),unique(user_id,date,kind), foreign key(user_id,place_id) references public.places(user_id,id)
);
create table public.entry_revisions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 entry_id uuid not null, revision integer not null, request_id uuid not null, snapshot jsonb not null, prior_snapshot jsonb,
 created_at timestamptz not null default now(), unique(user_id,id),unique(user_id,request_id),unique(user_id,entry_id,revision),
 foreign key(user_id,entry_id) references public.daily_entries(user_id,id) on delete cascade
);
create table public.stays (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 place_id uuid not null, place_version_id uuid not null, start_at timestamptz not null, end_at timestamptz,
 kind text not null check(kind in ('day','night','both')), confirmed boolean not null default false,
 created_at timestamptz not null default now(), unique(user_id,id),check(end_at is null or end_at>start_at),
 foreign key(user_id,place_id) references public.places(user_id,id),
 foreign key(user_id,place_version_id) references public.place_versions(user_id,id)
);
create table private.connections (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 provider text not null, status text not null default 'disconnected', vault_secret_id uuid, generation integer not null default 1,
 last_synced_at timestamptz, expires_at timestamptz, error text, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id),unique(user_id,provider)
);
create table private.jobs (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 kind text not null, status text not null default 'queued' check(status in ('queued','running','succeeded','failed','cancelled')),
 payload jsonb not null, request_id uuid, progress integer not null default 0 check(progress between 0 and 100),
 message text, account_generation integer not null, provider text, connection_generation integer,
 message_id bigint, attempts integer not null default 0, lease_token uuid, lease_until timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(user_id,id),unique(user_id,request_id)
);
create table private.capture_audio (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 capture_id uuid not null, bytes bytea not null, mime_type text not null, expires_at timestamptz not null default now()+interval '24 hours',
 created_at timestamptz not null default now(),unique(user_id,id)
);
create table private.request_receipts (
 user_id uuid not null references public.profiles(user_id) on delete cascade, request_id uuid not null,
 operation text not null, result jsonb not null, created_at timestamptz not null default now(), primary key(user_id,request_id)
);
create table private.budget_months (
 user_id uuid not null references public.profiles(user_id) on delete cascade, month date not null,
 limit_usd numeric(12,6) not null default 10, spent_usd numeric(12,6) not null default 0, reserved_usd numeric(12,6) not null default 0,
 primary key(user_id,month),check(spent_usd>=0 and reserved_usd>=0)
);
create table private.budget_reservations (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade,
 month date not null, request_id uuid not null, amount_usd numeric(12,6) not null check(amount_usd>0), actual_usd numeric(12,6),
 status text not null default 'reserved', created_at timestamptz not null default now(),unique(user_id,id),unique(user_id,request_id),
 foreign key(user_id,month) references private.budget_months(user_id,month) on delete cascade
);

create table public.factor_logs (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, entry_id uuid not null, code text not null, data jsonb not null, foreign key(user_id,entry_id) references public.daily_entries(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.symptom_logs (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, entry_id uuid not null, code text not null, data jsonb not null, foreign key(user_id,entry_id) references public.daily_entries(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.daily_metrics (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, date date not null, code text not null, value double precision, unit text not null, label text not null default '', data jsonb not null default '{}', source jsonb not null, source_provider text not null, external_id text not null, observed_at timestamptz, local_time_zone text not null, imported_at timestamptz not null default now(), known_at timestamptz not null default now(), unique(user_id,source_provider,external_id,code), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.sleep_sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, night_date date not null, start_at timestamptz, end_at timestamptz, duration_seconds integer, score double precision, data jsonb not null default '{}', source jsonb not null, source_provider text not null, external_id text not null, local_time_zone text not null, imported_at timestamptz not null default now(), known_at timestamptz not null default now(),unique(user_id,source_provider,external_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.activities (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, start_at timestamptz not null, name text not null, type text not null, duration_seconds integer not null, distance_meters double precision, data jsonb not null default '{}', source jsonb not null, source_provider text not null, external_id text not null, local_time_zone text not null, imported_at timestamptz not null default now(),known_at timestamptz not null default now(),unique(user_id,source_provider,external_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.clinical_records (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, kind text not null, data jsonb not null, source_provider text not null, external_id text not null, known_at timestamptz not null default now(),unique(user_id,source_provider,external_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.health_events (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, type text not null check(type in ('illness','injury','other')), title text not null, start_date date not null, end_date date, notes text not null default '', symptoms jsonb not null default '[]', source jsonb not null default '{"provider":"manual"}',check(end_date is null or end_date>=start_date), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.captures (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, date date not null, kind text not null check(kind in ('day','night')), request_id uuid not null, status text not null default 'queued', transcript text, error text, base_revision integer not null default 0, saved_revision integer, entry_id uuid, unique(user_id,request_id), foreign key(user_id,entry_id) references public.daily_entries(user_id,id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.capture_items (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, capture_id uuid not null, data jsonb not null, foreign key(user_id,capture_id) references public.captures(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.ai_runs (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, capture_id uuid, data jsonb not null, known_at timestamptz not null default now(), foreign key(user_id,capture_id) references public.captures(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.raw_records (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, source_provider text not null, external_id text not null, data jsonb not null, observed_at timestamptz, imported_at timestamptz not null default now(), known_at timestamptz not null default now(),unique(user_id,source_provider,external_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.insight_snapshots (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, date date not null, data jsonb not null, input_version text not null, version integer not null default 1, known_at timestamptz not null default now(), superseded boolean not null default false, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.weather_snapshots (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, date date not null, place_version_id uuid not null, data jsonb not null, input_version text not null, known_at timestamptz not null default now(), foreign key(user_id,place_version_id) references public.place_versions(user_id,id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.weather_links (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, entry_id uuid not null, weather_snapshot_id uuid not null, foreign key(user_id,entry_id) references public.daily_entries(user_id,id) on delete cascade, foreign key(user_id,weather_snapshot_id) references public.weather_snapshots(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.import_runs (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, source_provider text not null, request_id uuid not null, status text not null default 'dry_run', data jsonb not null, known_at timestamptz not null default now(),unique(user_id,request_id), created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.provenance (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, import_run_id uuid, raw_record_id uuid, target_table text not null, target_id uuid not null, data jsonb not null, foreign key(user_id,import_run_id) references public.import_runs(user_id,id) on delete cascade, foreign key(user_id,raw_record_id) references public.raw_records(user_id,id) on delete cascade, created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

create table public.consent_events (id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(user_id) on delete cascade, feature text not null, granted boolean not null, data jsonb not null default '{}', created_at timestamptz not null default now(), updated_at timestamptz not null default now(),unique(user_id,id));

alter table private.capture_audio add foreign key(user_id,capture_id) references public.captures(user_id,id) on delete cascade;
alter table public.profiles enable row level security;
create policy owner_access on public.profiles for select to authenticated using (private.has_access(user_id));
grant select on public.profiles to authenticated;
revoke all on public.profiles from anon;
create index profiles_owner_idx on public.profiles(user_id);
alter table public.places enable row level security;
create policy owner_access on public.places for select to authenticated using (private.has_access(user_id));
grant select on public.places to authenticated;
revoke all on public.places from anon;
create index places_owner_idx on public.places(user_id);
alter table public.place_versions enable row level security;
create policy owner_access on public.place_versions for select to authenticated using (private.has_access(user_id));
grant select on public.place_versions to authenticated;
revoke all on public.place_versions from anon;
create index place_versions_owner_idx on public.place_versions(user_id);
alter table public.daily_entries enable row level security;
create policy owner_access on public.daily_entries for select to authenticated using (private.has_access(user_id));
grant select on public.daily_entries to authenticated;
revoke all on public.daily_entries from anon;
create index daily_entries_owner_idx on public.daily_entries(user_id);
alter table public.entry_revisions enable row level security;
create policy owner_access on public.entry_revisions for select to authenticated using (private.has_access(user_id));
grant select on public.entry_revisions to authenticated;
revoke all on public.entry_revisions from anon;
create index entry_revisions_owner_idx on public.entry_revisions(user_id);
alter table public.stays enable row level security;
create policy owner_access on public.stays for select to authenticated using (private.has_access(user_id));
grant select on public.stays to authenticated;
revoke all on public.stays from anon;
create index stays_owner_idx on public.stays(user_id);
alter table public.factor_logs enable row level security;
create policy owner_access on public.factor_logs for select to authenticated using (private.has_access(user_id));
grant select on public.factor_logs to authenticated;
revoke all on public.factor_logs from anon;
create index factor_logs_owner_idx on public.factor_logs(user_id);
alter table public.symptom_logs enable row level security;
create policy owner_access on public.symptom_logs for select to authenticated using (private.has_access(user_id));
grant select on public.symptom_logs to authenticated;
revoke all on public.symptom_logs from anon;
create index symptom_logs_owner_idx on public.symptom_logs(user_id);
alter table public.daily_metrics enable row level security;
create policy owner_access on public.daily_metrics for select to authenticated using (private.has_access(user_id));
grant select on public.daily_metrics to authenticated;
revoke all on public.daily_metrics from anon;
create index daily_metrics_owner_idx on public.daily_metrics(user_id);
alter table public.sleep_sessions enable row level security;
create policy owner_access on public.sleep_sessions for select to authenticated using (private.has_access(user_id));
grant select on public.sleep_sessions to authenticated;
revoke all on public.sleep_sessions from anon;
create index sleep_sessions_owner_idx on public.sleep_sessions(user_id);
alter table public.activities enable row level security;
create policy owner_access on public.activities for select to authenticated using (private.has_access(user_id));
grant select on public.activities to authenticated;
revoke all on public.activities from anon;
create index activities_owner_idx on public.activities(user_id);
alter table public.clinical_records enable row level security;
create policy owner_access on public.clinical_records for select to authenticated using (private.has_access(user_id));
grant select on public.clinical_records to authenticated;
revoke all on public.clinical_records from anon;
create index clinical_records_owner_idx on public.clinical_records(user_id);
alter table public.health_events enable row level security;
create policy owner_access on public.health_events for select to authenticated using (private.has_access(user_id));
grant select on public.health_events to authenticated;
revoke all on public.health_events from anon;
create index health_events_owner_idx on public.health_events(user_id);
alter table public.captures enable row level security;
create policy owner_access on public.captures for select to authenticated using (private.has_access(user_id));
grant select on public.captures to authenticated;
revoke all on public.captures from anon;
create index captures_owner_idx on public.captures(user_id);
alter table public.capture_items enable row level security;
create policy owner_access on public.capture_items for select to authenticated using (private.has_access(user_id));
grant select on public.capture_items to authenticated;
revoke all on public.capture_items from anon;
create index capture_items_owner_idx on public.capture_items(user_id);
alter table public.ai_runs enable row level security;
create policy owner_access on public.ai_runs for select to authenticated using (private.has_access(user_id));
grant select on public.ai_runs to authenticated;
revoke all on public.ai_runs from anon;
create index ai_runs_owner_idx on public.ai_runs(user_id);
alter table public.raw_records enable row level security;
create policy owner_access on public.raw_records for select to authenticated using (private.has_access(user_id));
grant select on public.raw_records to authenticated;
revoke all on public.raw_records from anon;
create index raw_records_owner_idx on public.raw_records(user_id);
alter table public.insight_snapshots enable row level security;
create policy owner_access on public.insight_snapshots for select to authenticated using (private.has_access(user_id));
grant select on public.insight_snapshots to authenticated;
revoke all on public.insight_snapshots from anon;
create index insight_snapshots_owner_idx on public.insight_snapshots(user_id);
alter table public.weather_snapshots enable row level security;
create policy owner_access on public.weather_snapshots for select to authenticated using (private.has_access(user_id));
grant select on public.weather_snapshots to authenticated;
revoke all on public.weather_snapshots from anon;
create index weather_snapshots_owner_idx on public.weather_snapshots(user_id);
alter table public.weather_links enable row level security;
create policy owner_access on public.weather_links for select to authenticated using (private.has_access(user_id));
grant select on public.weather_links to authenticated;
revoke all on public.weather_links from anon;
create index weather_links_owner_idx on public.weather_links(user_id);
alter table public.import_runs enable row level security;
create policy owner_access on public.import_runs for select to authenticated using (private.has_access(user_id));
grant select on public.import_runs to authenticated;
revoke all on public.import_runs from anon;
create index import_runs_owner_idx on public.import_runs(user_id);
alter table public.provenance enable row level security;
create policy owner_access on public.provenance for select to authenticated using (private.has_access(user_id));
grant select on public.provenance to authenticated;
revoke all on public.provenance from anon;
create index provenance_owner_idx on public.provenance(user_id);
alter table public.consent_events enable row level security;
create policy owner_access on public.consent_events for select to authenticated using (private.has_access(user_id));
grant select on public.consent_events to authenticated;
revoke all on public.consent_events from anon;
create index consent_events_owner_idx on public.consent_events(user_id);
alter table private.connections enable row level security;
revoke all on private.connections from public,anon,authenticated;
alter table private.jobs enable row level security;
revoke all on private.jobs from public,anon,authenticated;
alter table private.capture_audio enable row level security;
revoke all on private.capture_audio from public,anon,authenticated;
alter table private.request_receipts enable row level security;
revoke all on private.request_receipts from public,anon,authenticated;
alter table private.budget_months enable row level security;
revoke all on private.budget_months from public,anon,authenticated;
alter table private.budget_reservations enable row level security;
revoke all on private.budget_reservations from public,anon,authenticated;

-- Writes go through authenticated server routes only, preserving immutable revisions and profile flags.
revoke insert,update,delete on all tables in schema public from anon,authenticated;
revoke all on all functions in schema pgmq from public,anon,authenticated;
revoke all on all tables in schema pgmq from public,anon,authenticated;
alter table pgmq.q_lifehint_jobs enable row level security;
alter table pgmq.a_lifehint_jobs enable row level security;
revoke all on all functions in schema private from public,anon;
