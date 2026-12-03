-- Optional owner-supplied facts only. Null preserves unanswered/explicitly cleared.
-- Existing profile ownership/RLS and server-only mutation permissions apply.
alter table public.profiles
  add column birth_date date,
  add column biological_sex text,
  add constraint profiles_birth_date_valid check (
    birth_date is null or (
      birth_date >= date '0001-01-01'
      and birth_date <= (current_timestamp at time zone time_zone)::date
    )
  ),
  add constraint profiles_biological_sex_valid check (
    biological_sex is null or biological_sex in ('female', 'male', 'intersex')
  );

comment on column public.profiles.birth_date is 'Optional explicit calendar birth date; age is calculated using the profile local date.';
comment on column public.profiles.biological_sex is 'Optional owner-reported biological sex. Null means unanswered; never inferred.';
