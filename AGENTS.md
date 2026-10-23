# LifeHint agent instructions

## Coordination and models
- The coordinating agent is the user's only development contact. Delegate bounded tasks and report back to that coordinator. Route questions, external permissions, and scope decisions through the coordinator.
- Never use any Astra model without explicit permission from the human user. This applies to all agents, reviewers, subagents and automatic fallbacks. Default development model: gpt-6.1-sol. Subagents may be used, subject to the same rule and coordinated capacity.
- Follow docs/superpowers/plans/2026-10-23-lifehint-local-first-draft.md and docs/product-spec.md. Track actual progress and verification in the coordinator's plan-specific ledger.
- Shared manifests, lockfile and environment settings are coordinator-owned. Do not change them without coordination. Only the coordinator applies migrations to the shared development database.

## Product
- App name LifeHint; intended future domain lifehint.app. UI language Norwegian Bokmal. One private owner initially, plus isolated synthetic demo/test users.
- Next.js App Router, TypeScript strict, Tailwind, shadcn/ui primitives. Search shadcn's registry/docs before writing custom UI. Lucide icons. System/light/dark theme with system default.
- No n8n. No Astra. No disease predictions, automatic diagnoses or treatment changes. Garmin lifestyle logging is unavailable until documented Personal API access exists.
- Garmin data is ingested into our database; screens do not depend on direct Garmin requests.

## Local isolation
- Work only on LifeHint resources. Never stop/reset/reconfigure Voysa, change shared Supabase authentication, or link this repo to an existing cloud project.
- Local LifeHint ports: app 3008, API 55321, database 55322, Studio 55323, mail 55324. Other enabled services must use the 553xx range. All local backend services bind to loopback.
- Tests must use a separate LifeHint test database. Destructive helpers must validate the local hostname, expected project and allowed test port before running. Never reset development data as part of verify.
- New migrations must be created with the installed Supabase CLI. Commit migrations, not ad-hoc undocumented database changes.

## Private data and secrets
- This repository is public. Never commit real health data, private place coordinates, actual export/import files, source account identifiers, keys, tokens, transcripts or recordings.
- Keep private inputs and reports in ignored .local/. Synthetic fixtures must be explicitly synthetic and must not be derived from the user's records.
- No secrets in NEXT_PUBLIC_* except the public Supabase URL/publishable key. Never print env files or matching secret lines. OpenAI setup uses the secure Platform flow. Garmin secrets stay in Vault.
- Health data, places, audio and API responses must not be placed in browser offline caches, localStorage or shared CDN caches. Only static app files may be cached. Theme is an allowed non-sensitive local UI preference.
- Every personal row needs ownership, RLS and same-owner foreign references. Do not use user-editable metadata for authorization. Private worker access must derive ownership from trusted jobs, not submitted user IDs.

## Data semantics
- Preserve source identity, units, observed time, local date/time zone, imported time and known-at time. Missing is not zero or no.
- Day and night-to dates are distinct. Backfill and revisions are first-class and must invalidate affected calculations without rewriting what was known for old snapshots.
- Legacy sleep durations use hours.minutes; sheet year is explicitly corrected to 2026 while preserving original text. Overnight HRV is distinct from the sheet's rolling HRV average, whose reference period remains unconfirmed.
- User scope update 2026-10-23: speech UI and live transcription acceptance are deferred. The first draft uses the manual form and optional text interpretation with the same save/review rules. Keep audio foundations for later.
- Voice may auto-save unambiguous ordinary journal facts with receipts/undo. Ambiguity remains a draft; medication doses, diagnoses and laboratory values require review.

## Verification
- Run pnpm lint, pnpm typecheck, relevant tests and pnpm build. Verify rendered desktop/mobile screens and light/dark/system theme.
- Review each bounded task and the integrated application. A passing build does not prove auth, RLS, jobs, integration calls or visual quality.
- Do not mark the full goal complete until real Garmin, OpenAI, weather and both private imports have been verified. Missing credentials are outstanding work, not a reason to replace live acceptance with mocks.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
