# LifeHint training prototype implementation plan

Approved in chat 2026-10-25: immutable templates, ordered exercises with optional text descriptions, explicit Garmin activity linking, all-import-history counts. No per-execution overrides or automatic legacy conversion.

Architecture: two owner-scoped tables, immutable template content and one revisioned nullable link per Garmin activity. Reuse authenticated API, private/no-store reads, request receipts and source revision history with a dedicated audit function that does not invalidate health insights. Keep current dirty feature checkout; coordinate shared files and database operations with Implementer v2. No manifest/env changes or commits of unrelated work.

## Tasks
- [x] Domain validation and CLI-created migration: RLS, same-owner references, immutable content, revision/audit, cascade deletion.
- [x] Owner-scoped server/API and computed counts: request replay, concurrency, paging, archive/unarchive.
- [x] Training route/editor/list/detail and activity linking using existing shadcn primitives; desktop/mobile access.
- [x] Export/delete/disconnect and ordinary Garmin replay preservation.
- [x] Isolated DB/unit/browser tests, lint/type/build, rendered themes, independent review and private live acceptance.

## Review focus
- Late retries cannot undo newer choices; revisions survive unlink.
- Cross-owner, anonymous and MFA-pending access cannot read/write personal rows.
- Garmin data erasure removes link revisions/receipts; templates remain.
- Archive/link races are serialized; archived historical links remain readable.
- No initial save, cached sensitive data or reinterpretation of archived private plans.

Tests: tests/workouts.test.ts, tests/workouts-db.test.ts, tests/workouts.spec.ts. New implementation units: src/domain/workouts.ts, src/server/workouts.ts, src/components/workouts.tsx, src/components/activity-workout.tsx, src/app/(app)/health/training/page.tsx. Shared integration is additive and coordinated. Test DB is loopback lifehint-test port 55332; dev migration apply is delegated to existing coordinator. Actual progress lives in .local/training-prototype/progress.md.

Verification completed 2026-10-25: full unit/isolated DB suite 347/347, production browser regression/acceptance 36/36 (training, health profile, diary and journal), lint/typecheck/production build. Desktop/mobile light/dark/system and console checks passed. Independent review: no Critical/Important; minor refreshed archive metadata fixed. Existing SVG icon declared in metadata after production test caught favicon 404. Real stored Garmin activity replay/link/count was checked within a fully rolled-back transaction with no external calls, source changes or jobs; private report remains ignored. No per-execution logging, saved-content editing or automatic legacy conversion added.
