# LifeHint usability improvements implementation plan

> For execution, use the applicable execution workflow and track actual results in this plan. The coordinator owns shared files and integrations.

**Goal:** Improve the clarity, accessibility and mobile usability of LifeHint, excluding Innsikt.

**Architecture:** Refine the existing product and shared components in independently reviewable increments. Keep data contracts and recording semantics intact; do not redesign the application or alter medical facts.

**Stack:** Next.js App Router, TypeScript, shadcn/ui, Sonner, Vitest and Playwright.

**Spec:** `docs/product-spec.md`; baseline `docs/superpowers/plans/2026-10-23-lifehint-local-first-draft.md`; the Impeccable review in this conversation.

## Constraints and review focus

- Norwegian Bokmål, system/light/dark themes, mobile and desktop, shadcn registry-first. No changes to Innsikt.
- Protect private data; use synthetic test users and the isolated test database. No production data in fixtures or reports.
- Preserve day versus night-to dates, missing versus zero, source identity, provenance, revision conflicts and draft protection.
- Preserve existing consent and review rules for interpreted text and medical data. No new automatic diagnoses or treatment recommendations.
- The existing root `Toaster` in `src/components/providers.tsx` is the single Sonner instance. Use Sonner for discrete success/error and actionable undo; keep ongoing or persistent save state next to the form with accessible status. Avoid duplicate toasts for each autosave, and never put personal health details in a toast.
- Before UI code, consult installed Next.js documentation and shadcn registry/docs; preserve existing changes and follow project instructions.
- Verify long text, no data, failed requests, concurrent edits, keyboard/screen-reader names, time-zone transitions and interrupted drafts in the owning task.

## Progress ledger

- [x] 1. Accessible clarification controls and mobile targets.
- [x] 2. Saving feedback and partial Garmin status.
- [x] 3. Workout execution flow.
- [x] 4. Training overview and exercise library.
- [x] 5. Diary and health profile.
- [x] 6. Settings navigation.
- [x] 7. Integrated verification and review.

Record commands, outcomes, limitations and review decisions here as work proceeds. No implementation or verification has yet been performed under this plan.

### Coordinator preflight, 29 November 2026

- Baseline: existing branch `feat/local-first-draft`, normal checkout with substantial pre-existing tracked and untracked work. Ruling: reuse this checkout because the requested improvements build on those uncommitted files; a clean worktree at HEAD would omit them. Do not commit or overwrite unrelated work.
- Shared interface scan: tasks 1 and 2 share journal controls; task 1 owns `text-capture.tsx` and touch styles, task 2 owns save state and source notice. Tasks 3 and 4 share workout detail; serialize their work. Tasks 4–6 have distinct primary components but share application styling; task 1 alone owns `globals.css` during the first wave. Task 7 integrates all changes. No conflicting requirements found; preserve data semantics and accessible status across all tasks.
- Task self-check: tasks 1–6 specify scoped UI changes and relevant verification; task 7 consolidates project-wide verification. Task 3 must preserve hidden values, date/time-zone ambiguity and existing recorded data. Task 5 must preserve original source text. All tasks retain the global privacy constraints.
- First wave: task 1 accessibility, task 3 workout execution and task 6 settings assigned to separate GPT-6.1 Terra Medium agents. No shared manifest, migration or ledger edits delegated.
- Task 6 implementation reported: four settings sections with anchor/focus navigation; focused ESLint and typecheck passed. Playwright was interrupted on test-server startup, so browser verification remains open. Independent review is in progress.
- Task 1 implementation reported focused ESLint and typecheck passing; browser verification in progress on isolated test server. Network access to web guidance and shadcn registry was unavailable to the implementer; use installed documentation and report this limitation.
- Task 1 independent review identified duplicate accessible names for repeated items with identical or empty labels; returned to implementer for correction and test. Browser test startup failed; verification remains open.
- Task 3 implementation reported 18 relevant Vitest tests, focused ESLint and typecheck passing. Browser run could not start; actual save/reopen, DST and interrupted-draft flow remain open. Independent review in progress.
- Task 6 independent review found no confirmed regression but requested tests for consent, export/re-auth, draft preservation and actual keyboard navigation; returned to implementer.
- Coordinator obtained modern-web-guidance `forms` and `accessibility` through permitted network access; form labels must be programmatically associated and status announcements polite and non-noisy. The separate test server must be serialized and its process ownership checked before cleanup.
- Task 3 independent review identified interval duration hidden behind extra fields and possible loss of repetitions after toggling exhaustion; returned to implementer with required interaction coverage.
- Task 1 follow-up assigns stable proposal positions to repeated clarification controls; targeted lint/typecheck passed. Synthetic Playwright test passed using installed Chrome and the shared isolated server; independent re-review remains.
- Task 6 follow-up added safe mocked coverage; synthetic Playwright navigation, consent, draft and export test passed. Review found no production regression; theme and integrated checks remain.
- Task 2 implemented; focused lint/typecheck and 12 Vitest tests passed. Independent review found external refresh can bypass protection for nested text/factor drafts; returned to implementer.
- Task 5 implemented; five focused Vitest tests, lint and typecheck passed; independent review pending. Browser verification pending.
- Test infrastructure: server `node --import tsx scripts/test-web.ts` on 3018 uses isolated test DB; executable Chrome selected via `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Combined browser run: accessibility and settings passed; training suite 4 passed, desktop light timed out at synthetic login during initial compile. Repeat after warmup and after task 3 fixes.
- Task 3 second review found remaining interval, stale copied repetition and dropset draft issues; returned to implementer. Never mark task reviewed until those are resolved and re-reviewed.
- Task 3 subsequent correction received a clean scoped static re-review; focused Vitest/lint/typecheck passed, browser verification underway.
- Task 2 nested-draft refresh guard corrected and regression test added; independent re-review and browser verification remain.
- Task 5 review found a possible night-only chart issue and questioned availability of original source details; implementer is investigating both without expanding private data access.
- Task 4 assigned to GPT-6.1 Terra Medium, avoiding shared task-3 files while their verification completes.
- Task 4 mobile filter disclosure implemented; focused Vitest and lint passed, with red/green reported. Independent review found no confirmed defect but requested additional filter/long-name coverage; returned to implementer.
- Task 5 night-only chart fix preserves night-to dates and separates series by kind; focused tests passed. Source-history review established that existing owner-authorized detail responses include original and revision data not exposed in UI; implementer is adding a private, explicit disclosure without changing API or showing identifiers.
- Task 2 follow-up review found that initial regression did not isolate nested drafts; separate factor-only/text-only cases have been added, pending independent review and browser execution.
- Task 1 second independent review found no remaining issue with duplicate/empty labels; browser test passed. Full mobile/theme integration still belongs to task 7.
- Task 5 source/history disclosure and night series implemented with synthetic render tests; original unknown/nested keys deliberately excluded pending privacy review. Independent re-review in progress. Ongoing broad browser run has one health failure, not yet diagnosed.
- Combined Playwright run (installed Chrome, isolated DB): 32/38 passed. Six failures: health direct link loading, keyboard tab selection, conflict test duplicate locator, health numeric test timeout, training desktop auth timeout and training mobile edit-save remaining open. Conflict locator corrected; targeted diagnosis/retests required for all others. Test server is shared; serialize further browser runs.
- Task 5 follow-up displays documented clinical import fields and mapped source provider; owner-scoped detail endpoint remains unchanged, identifiers omitted. Independent re-review required.
- Task 4 review found no code defect; expanded tests cover all three filters, reset, desktop/mobile and many/long-name workouts. Browser run remains.
- Task 2 independent re-review confirms the two added draft-only regressions isolate the original guard failure; browser execution remains.
- Task 3 mobile dark execution test passed on focused rerun, including edit/save, DST, canceled draft and hidden values. Initial timeout cause was not established; desktop light rerun remains.
- Task 5 review of documented source fields resulted in adding `sport` and `exercise_name`; focused review found no remaining specific omission in these fields. Arbitrary unknown/nested source objects remain deliberately excluded from UI; full unfiltered source-text accessibility is not established. Focused unit tests passed; targeted browser retests in progress.
- Targeted health browser rerun: direct link, keyboard/theme layout, conflict and numeric zero tests passed; conflict locator corrected to scope to visible comparison. Previous intermittent causes for loading/keyboard timeouts unconfirmed.
- Task 2 factor-only and text-only external refresh browser regressions passed against isolated server. Independent static re-review found them correctly isolated.
- Task 4 additional coverage added desktop category and overflow checks before navigation. Central exercise/training browser run in progress.
- Integrated independent review assigned to GPT-6.1 Terra Medium. Full lint/typecheck/test/build and full theme/visual checks remain.
- Central browser run after fixes: `autosave-races`, `exercise-library`, `workouts`, `training-versioning`: **22/22 passed**, including desktop/light and mobile/dark execution and 12-workout long-name cases. Other three health failures and conflict test passed focused reruns. Initial six-failure broad run remains documented above.
- Integrated review found arbitrary original source text not exposed; reviewed schema is unbounded and could carry secrets in arbitrary fields or text. Implementer retained explicit clinical allowlist and added notice for hidden fields, not an unreliable blocklist. This plan requirement remains open pending a trustworthy classification or other authorized design; do not mark task 5 complete.
- Full lint passed after removing our own temporary `.next-accessibility` build directory; full typecheck and production build passed. Full Vitest: 352 passed, 215 skipped, 2 failed; one history test was observed while its implementation was still being written and passed on focused rerun; the Docker transport failure reproduced separately. Synthetic-only investigation found HTTP upgrade request body handling drops bytes; fix assigned to GPT-6.1 Terra Medium, no Docker resources modified.
- Task 5 empty-source browser test passed. Metric-search test failed due to an ambiguous status locator when a loading status was also present; test correction assigned, rerun required.
- Task 5 diary browser suite rerun: **3/3 passed**, including metric search and empty-source date navigation. Synthetic unit coverage now includes manual, sleep, activity, events and MET/Frost by day/night; independent scoped review found no defect.
- Visual evidence inspected: synthetic health at 390/dark and 1440/light, training at 390/dark and 1365/light, and today at 360/dark. Health targeted tests checked light/dark/system on desktop/mobile. An older `frontend-refinement.spec.ts` expects a health form that no longer exists and timed out after capturing today; the remaining obsolete cases were interrupted. More current visual/theme coverage is still required for all changed surfaces.
- Docker transport synthetic test exposed guard/framing issues on independent review; implementer is correcting these and adding regressions. Full lint/test/build must be rerun after changes settle.
- Transport follow-up initially passed 8 synthetic tests, but re-review identified a non-101 upgrade/pipelining bypass and encoded-path risk; sent back for a further fix and review. No real Docker resources were changed.
- Existing owner-authorized export is being checked for full original/source-history access, to assess task 5 without introducing unsafe disclosure of arbitrary imported objects.
- Full Vitest after initial transport fix: **361 passed, 215 skipped**; this predates subsequent proxy changes and requires rerun. Production build passed before later UI and proxy changes.
- Transport now gates raw tunnels on upstream HTTP 101 and restricts upgrade paths; 9 synthetic tests, focused lint and typecheck passed. Further independent review and actual local CLI compatibility remain open.
- Source fields: owner-scoped export includes stored originals and source revisions in JSON; detail UI now links to full-account export with recent-auth explanation when some fields are hidden. Arbitrary source text is still not directly readable in the health editor; this remains an explicit limitation.
- Updated `frontend-refinement.spec.ts` for the current dialog: **7/7 passed** across 360/390/768/834/1024/1440px, light/dark/system, reduced motion and keyboard/focus. Synthetic screenshot inspection covered today, health and training on mobile and desktop.
- Final Docker transport review found no further concrete issue after 101 gating and graceful EOF handling; focused suite **11/11 passed**, including early 101, full 502 and 4 MiB slow-reader. This synthetic evidence does not establish actual Supabase CLI/Engine compatibility.
- Full Vitest with `LIFEHINT_TEST_DATABASE_URL` loaded privately from the isolated test configuration is running; no development reset.
- Final stable Vitest run against isolated test DB: **115 files, 579 tests passed**, none skipped. Final lint, typecheck and build passed; synthetic browser suites and focused reruns described above passed. The temporary test web server was stopped; development backend and app were not intentionally stopped.
- Impeccable detector reported no findings for the changed TSX targets. Integrated static review found no additional concrete defect after the final corrections; the hidden-source export link was verified with a synthetic canceled-navigation browser test.
- Remaining: task 5 direct readable access to arbitrary original source text requires an appropriate trustworthy source classification; current UI displays reviewed clinical fields and links to owner-authorized full export. Task 7 still needs real Supabase CLI/Docker proxy compatibility and the project-mandated live Garmin/OpenAI/weather/private import acceptance. These cannot be inferred from synthetic tests.
- Read-only real integration check: installed Supabase CLI `status --output json` for `lifehint-test` succeeded through `startWithLoopback` without printing returned credentials or changing services. This validates status/ordinary API forwarding, not live exec/attach upgrade behavior.
- Historical project ledger documents real Garmin, MET/Frost, OpenAI and both private imports as verified for the first draft; these were not repeated during this UI plan. A new synthetic owner-isolation/export test passed, preserving unknown nested source text and revision values. Review identified that the existing shared test URL guard does not itself verify project identity; an explicit fail-closed LifeHint test-container check is being added to the new test before setup and cleanup. Existing shared guard limitations remain to be recorded.
- The new export test now checks exact PostgreSQL loopback URL, local Docker context, test container/network and exclusive 55332 binding before setup and cleanup, verifies its synthetic user identities, and imports a fresh database module after validation. Three focused tests passed; independent review found no concrete defect. TOCTOU and the pre-existing shared guard's weaker project-identity check remain documented limitations.
- Synthetic export verification confirmed unknown/nested original text and before/after revisions remain present in the owner's export and absent from a second owner's export; endpoint auth/recent-login is covered separately. Full direct readability of unknown originals in the editor remains unresolved.
- Real isolated Docker check: `docker exec supabase_db_lifehint-test true` succeeded through `startWithLoopback` without modifying files or data. This demonstrates one actual CLI/Engine exec flow, while not proving every possible Docker upgrade endpoint.
- Final full Vitest after the guarded export test: **116 files, 582 tests passed**, none skipped, against the isolated test DB. `git diff --check` passed. The local development page returned HTTP 200.
- Final lint and typecheck passed after the strengthened export-test guard. User preference requested for direct display versus private export of unclassified source fields; keep task 5 and overall completion open until resolved.
- User decision: retain unknown/unclassified original fields in the private full-account export, rather than adding manual classification or displaying arbitrary content in the editor. Reviewed clinical fields remain directly visible, and the UI links to export with a privacy/re-auth explanation. This resolves task 5's source access decision; the export preserves the stored content, not necessarily the original file byte format.
- Integrated completion evidence: independent bounded and final reviews performed; full lint/typecheck/build passed; 116 Vitest files / 582 tests passed against the isolated test DB; focused browser suites and visual/theme/reduced-motion checks passed as recorded above. Live integration and private import acceptance was previously verified in the first-draft ledger, not repeated here. Real Docker proxy checks covered CLI status and one harmless test-container exec, not every endpoint. Shared test URL guard still has weaker project-identity verification outside the new test; the new test performs its own stronger checks.

## 1. Accessibility and touch targets — P1

**Files:** `src/components/text-capture.tsx`, `src/components/ui/button.tsx`, `src/app/globals.css`; relevant existing UI tests.

- [ ] Associate each clarification label with its Select trigger using unique IDs, including repeated items. Check day/night, energy, value, symptom severity and place; retain existing review and consent behavior.
- [ ] Give frequent mobile icon actions, journal rating options and night/day links at least 44 × 44 CSS pixels of interactive area without shrinking spacing or changing desktop layout unnecessarily.
- [ ] Add focused accessibility tests asserting accessible names for each applicable clarification type and distinct names for repeated items. Verify keyboard interaction and touch dimensions at mobile width.
- [ ] Run relevant tests and review in light/dark themes with keyboard focus visible.

## 2. Journal status and source feedback — P1/P2

**Files:** `src/components/entry-form.tsx`, `src/app/(app)/today/page.tsx`, `src/components/data-views.tsx`, existing journal tests.

- [ ] Show a persistent, unobtrusive inline status for pending, saving, saved and error states; announce meaningful changes accessibly. Keep error recovery, conflict handling and unsaved drafts intact. Use Sonner for discrete outcomes and undo rather than repeated success messages on every autosave.
- [ ] Show a Garmin connection problem when its actual status is error/expired even if some data exists. Distinguish known connection failure from ordinary missing data; do not infer the cause or replace missing values with zero.
- [ ] Test successful save, failure/retry, conflict, rapid edits and partial Garmin data. Check that notifications do not duplicate and remain visible above mobile navigation.

## 3. Workout execution — P2

**Files:** `src/components/workout-execution-editor.tsx`, `src/components/workout-detail.tsx`, `tests/workouts.spec.ts`, `tests/workout-executions.test.ts`.

- [ ] Make relevant recorded fields prominent for the selected workout format; provide an accessible «Flere verdier» disclosure for additional fields. Never silently discard existing or hidden values, or prefill unknown measurements.
- [ ] Display the selected time zone in plain language with an explicit «Endre» control; preserve editing and existing handling of DST gaps and repeated local times.
- [ ] Clarify the primary action as «Registrer gjennomføring» where appropriate. Preserve version history, Garmin linking and draft guards.
- [ ] Test a mixed workout, a pre-existing record with extra values, missing values, DST ambiguity and cancellation/reopening. Inspect the complete mobile flow before and after saving.

## 4. Training and exercises — P2

**Files:** `src/components/workouts.tsx`, `src/components/training-subnavigation.tsx`, `src/components/workout-detail.tsx`, `src/app/(app)/training/exercises/page.tsx` and associated exercise components/tests.

- [ ] Reduce repeated navigation and long expanded summaries while preserving access to every setup, exercise, version and archive state. Make setup, workout and execution terminology consistent.
- [ ] Evaluate a compact mobile filter disclosure with active-filter count; preserve search, category, equipment and muscle filters and indicate empty results clearly.
- [ ] Test long names, many workouts, archived items, active filter combinations and keyboard access. Review desktop and mobile using synthetic records.

## 5. Diary and health profile — P2

**Files:** `src/app/(app)/history/history-client.tsx`, `src/components/health-profile.module.css`, health profile components; `tests/history-refinement.spec.ts`, `tests/health-profile.spec.ts`.

- [ ] Group or make searchable the development metric choices, keeping selected metrics visible and preserving the current filtering semantics.
- [ ] Reduce redundant nesting and improve scanning of long descriptions and source details on mobile; keep all source text accessible and unchanged.
- [ ] Test no results, long source text, many metric options and keyboard navigation; verify historical date and night-to semantics remain unchanged.

## 6. Settings navigation — P2

**Files:** `src/app/(app)/settings/page.tsx`, associated settings components and styles; existing settings tests.

- [ ] Add accessible in-page navigation to grouped profile/appearance, connections, privacy/security and data sections without changing the underlying controls or save behavior.
- [ ] Preserve stable section anchors and clear focus placement; verify export/delete and consent controls retain existing protections.
- [ ] Test narrow screens, keyboard navigation, long place names and connection error states. Do not execute destructive actions against development data.

## 7. Integrated review

- [ ] Run `pnpm lint`, `pnpm typecheck`, relevant tests and `pnpm build`; use separate LifeHint test database for integration tests and never reset development data.
- [ ] Verify rendered desktop/mobile and light/dark/system themes, keyboard focus and assistive labels; check notification placement, reduced motion and error recovery.
- [ ] Review each bounded change and the integrated app, recording outcomes above. Run Impeccable detector on changed UI and assess findings rather than automatically removing meaningful design elements.
- [ ] Report outstanding live integration verification separately. Do not claim full product completion from mocks or a passing build.
