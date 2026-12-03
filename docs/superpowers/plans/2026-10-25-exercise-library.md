# Shared exercise library implementation plan

> Agentic workers: use bounded coordinated tasks with implementation and independent integrated review. Never Astra. No unsolicited commits of the dirty checkout.

**Goal:** A separate Training destination and searchable shared RepDB-backed exercise library for creating workouts.
**Architecture:** Existing Next.js authenticated API, Postgres shared nonpersonal catalogue, owner-scoped workout snapshots/receipts, guarded private operator import and existing shadcn controls. Preserve source annotations without introducing an analysis engine.
**Tech Stack:** Existing strict TypeScript/Next.js, Postgres/Supabase, Radix/shadcn, Vitest/Playwright.
**Spec:** docs/superpowers/specs/2026-10-25-exercise-library-design.md

## Global constraints
- RepDB content stays outside public git; only synthetic tests, importer code, source links and credit are committed candidates.
- Main3008/worker stay active; tests target only isolated55332/3018. Root owns dev migration and shared manifest/env changes.
- Source labels do not establish medical suitability, training dose, measured calories or goal completion. No private data is converted/shared.
- Explicit Avbryt closes immediately; other unsaved dismissal/navigation remains guarded. Dialog pixel breakpoint640px.

## Review focus
- User-generated exercise text is intentionally shared only after explicit sharing consent; no private author IDs escape projections.
- External asset URLs and imported text are untrusted. Validate HTTPS/provider paths and render plain text, never source HTML.
- Import retries and concurrent creation cannot duplicate definitions or overwrite historical workout snapshots.
- Choosing a guide does not replace per-workout prescriptions or confirm actual execution.
- Legacy routes, existing template mappings/activity links and mobile five-item navigation remain usable.

### Task 1 — Shared catalogue/server/import
Files: new src/domain/exercises.ts, src/server/exercises.ts, scripts/import-exercises.ts, CLI-created migration; tests/exercises.test.ts and exercises-db.test.ts. Integrate additive src/server/api.ts, domain/workouts.ts, server/workouts.ts, contracts/index.ts and account export if needed.
- [x] RED schema/import/database tests for preserved metadata, hostile URL/text, nulls, duplicate/idempotent creation, sharing consent, browser denial and unchanged workout snapshots.
- [x] Implement `GET /api/exercises?q=&category=&equipment=&muscle=&limit=&offset=`, returning `ExercisePage {exercises,total,nextOffset,filters:{categories,equipment,muscles}}`; `GET /api/exercises/:id` returns Exercise; POST requires explicit share:true and requestId, returns Exercise.
- [x] Exercise type follows design; media/credit have exact documented shape. Export types from domain/exercises.ts. Search results never expose raw source record/contributor identity. Default page20, max50.
- [x] CLI dry-run validates private input under ignored.local and loopback project. Apply imports into test first, root reviews/applies schema to dev and imports approved public vendor content. No seed in git.
- [x] Workout schema accepts optional exerciseId for backward compatibility. If present, server validates catalogue ID and snapshots catalogue name; prescription text remains user-supplied. Old imported templates remain untouched.
- [x] Run focused synthetic domain/DB tests on55332 and report migration name to root before dev apply.

### Task 2 — Navigation and catalogue UI
Files: app-shell.tsx, globals.css mobile columns, health-subnavigation.tsx, old health/training redirect, new training/page.tsx and training/exercises/page.tsx; new exercise-library/detail/picker/create components and styles.
- [x] Main Trening link and two subviews, old route redirect, retained personal health training preferences.
- [x] Search/filter/paged cards, guides with images/source credit, reusable picker and explicit shared-exercise form; source safety/MET fields do not become app advice.
- [x] Render desktop/mobile/light/dark/system and exercise list/detail empty/error/media failure states; keyboard access, stable search, no horizontal overflow.

### Task 3 — Workout exercise selection
Files: workout-editor.tsx, workout-detail.tsx, workouts.tsx, activity-workout.tsx; tests/workouts.spec.ts and new exercise-library.spec.ts.
- [x] Replace blank exercise-name fields with shared picker; allow new shared definition, then choose it. Separate optional per-workout text. Reordering uses stable draft IDs.
- [x] Saved template displays guide link for known exerciseId; snapshots and old imported rows are unchanged. Avbryt and retry semantics preserved.
- [x] Synthetic real Auth/API/DB tests prove shared search across two users, create→select→save→reload, concurrency/idempotency, stale/empty/error and legacy route behavior.

### Task 4 — Integration and acceptance
- [x] Update docs/product-spec.md, API/DB contract and README with attribution/setup. Record actual evidence privately in .local/exercise-library/progress.md.
- [x] Run full pnpm lint, pnpm typecheck, isolated pnpm test, isolated production pnpm build; then focused production Playwright with installed Chrome, screenshots outside repo and no browser errors.
- [x] Independent final review; address material findings and rerun appropriate checks. Verify dev app200/worker alive,3018stopped, no generated tsconfig changes or private/vendor data staged.
