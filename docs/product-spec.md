# LifeHint — first local draft

Approved product direction: a private Norwegian health PWA connecting measured Garmin data with user-reported energy, factors, symptoms, sleep context, places and weather. Screens: I dag, Registrer (Dag/Natt), Historikk, Innsikt, Meg. This file intentionally contains no private source data or account identifiers.

Scope update from the user, 2026-10-23: speech recording and live transcription acceptance are deferred. The current draft uses the manual form and optional OpenAI text interpretation. Keep the existing audio processing foundation for later, but offer no recording control in this release. Continue improving the existing interface and Norwegian copy before the joint product review.

## Required behavior
- Auth via email OTP, private registration allowlist, optional TOTP enforced server-side and in data access. Per-user RLS, same-owner relations and explicit recent authentication for sensitive operations.
- Source records, normalized observations and derived snapshots are distinct. Keep source IDs, units, provenance and observed/local/imported/known-at times. No implicit zero/no for missing data.
- Daily energy 1–5, optional notes, flexible typed factors, symptom severity where supplied, illness/injury episodes, sleep annotations. Backfill any past date; day vs night-to semantics, edit history, concurrency control, receipts and undo.
- Favorite and one-off places, versioned coordinates, dated stays, separate daytime and sleeping locations. Never assume a historical location or expose private place names to weather APIs.
- Garmin Personal imports sleep, HRV, resting HR, stress, Body Battery, steps, weight and activities when available. Source data is private in our DB, not fetched on every page. Bounded jobs, retries, rolling seven-day refresh, target 90-day initial window subject to verified access, twice-daily sync while worker runs. No documented lifestyle logging access; no scraping or two-way writes.
- Weather from MET Locationforecast and Frost where available, including sea-level air pressure in hPa. Forecast/observed/manual experiences remain distinct. Include attribution, cache semantics, time windows and coverage. Missing station data remains missing. Show moon phase and the illuminated percentage separately as calculated context at local noon on the selected date, using the known place/weather time zone or profile fallback. No inferred health relationship.
- Own OpenAI key and typed notes, with gpt-5.6-terra structured extraction. Speech recording/transcription is deferred; retain the existing 90-second audio processing foundation for later. Auto-save only unambiguous ordinary journal facts, show receipt/edit/undo; clarify dates/negation/unknown quantities/locations. Medical structured fields require review. No generated SQL or model-granted authorization.
- Internal OpenAI budget USD 10/calendar month with concurrent reservations and usage accounting. Consent per feature, limited input data, store:false, no sensitive logs. Temporary audio deleted after processing, at most 24h; visible deletable transcript. No claim that the provider has zero retention by default.
- Analytics in versioned TypeScript/backend + SQL: past 42-day median and variation with >=21 valid samples. Distinguish observation/possible relationship/insufficient data. No disease probabilities or treatment changes. Snapshots preserve their original inputs and known-at version. Recompute on backfill; never imply earlier access to late information.
- Import prototype entities and sleep-sheet history through private dry-run-first idempotent jobs; preserve uncertain values and source references. The sheet's event year is 2026 by explicit user instruction. Duration values are hours.minutes (8.51 = 8h51), distinct from spreadsheet time fractions. Overnight HRV maps separately; rolling HRV-average window is unconfirmed and excluded from normalized HRV comparisons.
- Show imported conditions/regimens/lab results/goals/preferences/training archive. Preserve unknown dates and comparison operators. Deduplicate sources conservatively, never merge uncertain activities blindly.
- Export and delete data including revisions/raw/AI traces; disconnect invalidates in-flight jobs. Static-only offline cache. Responsive desktop/mobile, accessible controls, system/light/dark themes and shadcn-first components with Lucide.

## Explicit exclusions
No cloud deployment, domain purchase, commercial multiuser service, native mobile integration, detailed nutrition engine, validated illness forecasts, n8n or Astra. No real health information, recordings, private exports or secrets in this public repo. Demodata is independent synthetic data, never copied from private records.

## Local architecture
Next.js App Router + authenticated API, Supabase Auth/Postgres/Storage/Vault/Queues, one local TypeScript worker with scheduler. Cron/Edge deployment transport is deferred to cloud publication; shared domain logic and durable queue remain reusable. App localhost:3008 HTTPS; API 55321, DB 55322, Studio 55323, mail 55324. Never change Voysa or shared credentials.

## Acceptance
Real Garmin/OpenAI text/weather and both private legacy imports must be verified, not replaced by demo-only completion. Live speech acceptance is deferred by the user. Demo, auth isolation, retries, dates, RLS, backfill, export/delete, budget, desktop/mobile themes, installation, no-sensitive-cache checks, production build and reproducible restart must pass. External missing credentials remain outstanding work.
