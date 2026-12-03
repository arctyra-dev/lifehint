# Training versioning implementation plan

> Agentic workers: use superpowers:subagent-driven-development for bounded coordinated tasks and independent review. No Astra, commits, manifests/env edits or development database changes by workers. Coordinator owns integration, application of migrations and final acceptance.

**Goal:** Reuse immutable workout versions with independent dated manual executions and optional Garmin links, preserving historical evidence.
**Architecture:** Add immutable owner-scoped workout/program snapshots around stable existing identities and original source JSON. Manual executions reference one exact snapshot and store user-recorded values separately. Existing API revisions, owner locks and idempotent receipts protect all mutations.
**Tech Stack:** Existing Next.js 16.4.2 App Router, strict TypeScript, PostgreSQL/Supabase, shadcn/Radix, Vitest and Playwright. No dependency changes.
**Spec:** docs/superpowers/specs/2026-10-26-training-versioning-design.md (user approved).

## Global constraints

- Norwegian Bokmål, existing theme tokens and UI primitives, private/no-store data, unknown distinct from zero.
- Preserve original template JSON, reconciliation hashes/receipts/indices. Source destinations explicitly use original content.
- Preserve dirty existing checkout and feat/local-first-draft branch. Reuse it because all current training work is uncommitted there; no copying or resets. No unsolicited commits.
- CLI-created migrations, isolated test DB55332 first; root alone applies dev55322. No resets, Voysa/global auth/cloud changes.
- Ledger: .local/training-versioning/progress.md; private evidence and screenshots stay ignored.

## Shared interfaces

Domain contracts belong to backend workers; UI must consume these names. Coordinate material changes through root.

- Existing `WorkoutTemplate` / summary gain `versionId:string`, `versionNumber:number`; stable `id` remains template ID, `revision` remains optimistic metadata revision.
- `WorkoutVersion` in `src/domain/workout-versioning.ts`: `{id,templateId,version:number,name,exercises:WorkoutExercise[],format?:WorkoutFormat,exerciseOrder?:number[],createdAt,knownAt,origin:string}`.
- `WorkoutProgramVersion`: `{id,programId,version:number,name,createdAt,knownAt,members:{templateId,versionId,versionNumber,name}[]}`.
- Ordinary `WorkoutExercise` gains optional `weightKg` (0–1000 finite number), summary/editor display it as kg. Existing exercises stay unchanged.
- `GET workout-templates/:id/versions` → `{versions:WorkoutVersion[],nextCursor:string|null}` newest first, bounded 20 (max50); `GET workout-templates/:id?version=<UUID|original>` preserves detail contract but returns selected snapshot. `POST .../:id/versions` consumes `{name,exercises,format?,expectedRevision,requestId}` → `WorkoutTemplate` current after creation/no-op. New source-order edits use the existing order endpoint and create snapshots atomically.
- `GET workout-programs/:id/versions` → `{versions:WorkoutProgramVersion[],nextCursor:string|null}`. Member links use exact snapshot. Program snapshots are generated transactionally on program creation/rename, template creation/move/content change. Archive remains separate.
- `WorkoutExecutionInput` in `src/domain/workout-executions.ts`: `{versionId,observedAt:ISO offset/UTC,timeZone,notes:string,exercises:{exerciseIndex:number,weightKg?,sets?,repetitions?,repetitionMode?,durationSeconds?,dropset?}[],activityId:string|null,requestId}`. Unique exact snapshot indices, no client-supplied exercise identity. Empty values are allowed; no implied performance. Editing adds `expectedRevision`; deletion consumes expectedRevision/requestId. Immutable version and template on edit.
- `WorkoutExecution`: input values without requestId plus `{id,templateId,versionNumber,templateName,localDate,revision,createdAt,knownAt}`. `GET .../:id/executions` → `{executions,nextCursor}` newest first bounded20/max50; POST same route → execution. PATCH/DELETE `workout-executions/:id`; GET single same path → execution. PATCH uses full editable payload except versionId can be included only if unchanged; conflict preserves editor draft.
- Garmin existing link response gains optional `versionId`, `versionNumber`, `versionOrigin`, `executionId`; optional versionId on link PUT pins explicit snapshot, otherwise latest. Activity link and execution refer to one consistent version; attaching existing activity link upgrades it to same execution and count deduplicates.
- Executors use explicit `activityId` to attach/detach owned Garmin data atomically with existing link state. Each activity has at most one manual execution. Garmin deletion removes source-derived references/audit but keeps independently entered execution values with activityId null.

## Review focus

Wrong owner/version/activity; stale editor/retry; legacy source links resolving latest replaced exercises; double-counting manual plus Garmin; migration falsely asserting past performance; DST/date/unknown values; archive/restore; program snapshots referencing mixed heads; export/deletion privacy.

## Task 1 — immutable version backend

Own domain/workouts.ts, domain/workout-versioning.ts, server/workouts.ts, server/workout-versions.ts, version migration, tests/workout-versioning*.test.ts. Coordinate execution migration with task2. Root owns api.ts/repository.ts/account.ts wiring.

- [x] Write failing schema/DB tests for preserved original JSON, first/version2, unchanged no-op, old content selection, order snapshot, program membership/head snapshot atomically, owner/RLS/revision/idempotency/archive.
- [x] Run focused tests and record RED. Create migration with installed CLI, implement contracts and owner-safe immutable snapshots; never apply dev DB.
- [x] Expose `listWorkoutVersions`, `createWorkoutVersion`, `listWorkoutProgramVersions` and integrate latest reads/order with existing server. Communicate exact callable signatures and migration apply instructions to root.
- [x] Apply own migration only isolated test55332 under validated target; run focused GREEN and existing workout/program/order/reconciliation regressions. Report changed files and review notes.

## Task 2 — manual execution backend

Own domain/workout-executions.ts, server/workout-executions.ts, execution migration, tests/workout-executions*.test.ts. Consume versions table shape from task1; agree FK names before SQL. Root owns API/account/repository wiring.

- [x] Failing schemas/DB tests: two independent uses of same snapshot, historical values after newer version, missing/zero/decimal, no duplicate indices, valid zoned observed date, revision/retry, owner/RLS, activity unique/same owner, archive and export/delete/disconnect behavior.
- [x] Observe RED, implement create/list/get/update/delete execution with owner locking, bounded lists, audit and receipts. Coordinate Garmin link interop with task1 through root before shared edits.
- [x] Apply own migration only isolated55332 after version migration; GREEN focused tests and report exact functions. No API/shared file edits without root coordination.

## Task 3 — version/execution UI

Own workout editor/detail/prescription, new execution editor/history and program history components, workouts/activity-workout, training route selected-version propagation and relevant render tests. No domain/server/migrations/shared manifests/env edits.

- [x] Fail-first render regressions for version/use actions, separate planned reference and empty actual values, ordinary weight and populated version editor. Read installed Next docs and search shadcn docs first.
- [x] Reuse accessible current components: new version initialized from exact selected snapshot, no dose guessing; exact old versions selectable, source original rendering, stable current navigation.
- [x] Manual execution editor with date/time/timezone, actual values/notes, explicit copy previous values, optional Garmin association; edit/delete, errors/retry/guard, histories and pagination. No browser persistence.
- [x] Program snapshot history and pinned member links; remove misleading locked-only copy, show version badges and clear total count wording.
- [x] Focused render GREEN and typecheck once backend contracts available; report browser selectors/flows.

## Task 4 — integration, review and acceptance (coordinator)

- [x] Wire authenticated API schemas/endpoints, selected-version GET, account exports, day/activity pinned version/name/reference and deduplicated counts. Preserve original source destinations.
- [x] Add real synthetic browser regression tests for two uses, version edit/replace/order, old history, previous values, manual without Garmin, link/deduplication, revision conflict, archive, desktop/mobile/system theme. Run RED then GREEN.
- [x] Review/apply only these new migrations to guarded dev55322 without resetting, compare before/after original training fingerprints privately.
- [x] Independent focused/backend and integrated review, fix material findings with regression coverage.
- [x] `pnpm lint`, `pnpm typecheck`, full isolated `pnpm test`, relevant Playwright suites, `pnpm build` all pass. Inspect fresh screenshots desktop/mobile/light/dark/system; app3008+worker alive, temporary3018 stopped.
- [x] Update product/API/DB docs and ledger with exact evidence; report bounded feature completion and limitations. No commit/push/deploy.
