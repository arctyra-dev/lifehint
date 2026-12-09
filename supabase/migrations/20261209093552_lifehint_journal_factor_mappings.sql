create table private.journal_factor_mappings (
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  kind text not null check (kind in ('day', 'night')),
  source_key text not null check (char_length(source_key) between 1 and 512),
  source_label text not null check (char_length(source_label) between 1 and 120),
  factor_code text not null check (char_length(factor_code) between 1 and 100),
  factor_label text not null check (char_length(factor_label) between 1 and 120),
  detail text check (char_length(detail) between 1 and 500),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, kind, source_key)
);

alter table private.journal_factor_mappings enable row level security;
revoke all on private.journal_factor_mappings from public, anon, authenticated;
