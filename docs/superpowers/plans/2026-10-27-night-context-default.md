# Night context badge and default implementation plan

> **For agentic workers:** Execute the bounded UI task with superpowers:executing-plans. Coordinator owns shared contracts, profile settings/backend, migrations and integration. No Astra.

**Goal:** Implement the user's two precise browser comments: binary biological-sex choices and a sleep-context badge before the location badge, with an optional profile default.

**Architecture:** Reuse existing Dialog/Button/Select primitives and per-night autosave. Add nullable profiles.default_sleeping_arrangement through the installed CLI. Initialize only new current/future night drafts from this preference; existing entries (including null), historical nights and daytime retain their own state. Opening/changing settings does not create or rewrite entries. Explicit per-night clear overrides the default.

**Tech Stack:** Existing Next App Router, strict TypeScript, shadcn, Lucide, owned PostgreSQL and revision/receipt infrastructure.

**Spec:** User browser comments 2026-10-27; optional unanswered values remain unknown. Remove Interkjønn from new choices/API, preserve existing facts/history without silently recoding them.

## Global constraints

- Norwegian Bokmal; existing light/dark/system themes and mobile layout.
- Preserve unrelated dirty checkout, private data, port3008 and worker. No env, manifest or lockfile edits, no commit/push/deployment.
- Test only isolated DB55332/app3018. Coordinator alone applies additive CLI migrations to development55322 after review.
- Ledger and private evidence: ignored .local/night-context-default/.

## Review focus

- A saved null or explicit per-night clear must never be replaced by the profile default.
- Defaults must not imply historical facts or write an entry merely by opening a date.
- Autosave retries, conflicts and undo retain exact per-night choices; daytime has no sleep badge.
- Header controls remain separate, keyboard accessible and fit at390px with long place names.
- Optional profile PATCH omission preserves the default; null clears it, owner/RLS/export rules remain intact.

## Tasks

- [x] UI worker: create a compact sleep-context dialog badge before RegistrationPlaceControl, remove the full-width field; preserve existing state/save handlers and expose unanswered/alone/shared_room/shared_bed. Adapt meaningful browser tests for dialog, keyboard/mobile/themes/retry/conflict. No default initialization changes in worker scope.
- [x] Coordinator: fail-first domain/profile DB/API tests; add defaultSleepingArrangement contract/schema/auth/PATCH/settings, reusable initial-choice helper and settings choices. Remove Interkjønn from UI/new API. Audit legacy values before narrowing schema, never infer replacement facts. Create and review additive migration with installed CLI.
- [x] Coordinator: integrate default initialization into EntryForm after worker handoff. Verify current/future drafts, historical/no existing entry, saved null/value, explicit clear and no writes on open.
- [x] Verify isolated database tests, integrated independent review, lint/typecheck/build, desktop/mobile/light/dark/system rendered screens. Apply reviewed migration without reset; verify actual app and retain private data fingerprints. Update contracts/product docs and ledger. Stop only test server.

## Verification

Installed-CLI migration applied to isolated test and guarded local development databases without reset or fact recoding; private fingerprints confirm existing profile/night/clinical/lab-group data preserved. Full suite555 tests passed; following independent review, the context-refresh regression was reproduced in the browser, fixed, and passed along with33 final relevant tests. lint, typecheck and production build passed. Responsive screenshots inspected and live app badges confirmed without editing owner entries. Final browser outcomes and private evidence are recorded in the ignored plan ledger. No commits, push, deployment, env or manifest changes.
