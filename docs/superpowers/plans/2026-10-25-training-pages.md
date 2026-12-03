# Training pages implementation plan

> Agentic workers: bounded URL contract and editor tasks; coordinator owns routes, integration, test harness and final verification. No Astra, commits, shared manifest/env changes or private conversion.

Spec: docs/superpowers/specs/2026-10-25-training-pages-design.md

## Review focus
- URL schemes, credentials, whitespace and long input are rejected; private URLs never enter the shared exercise catalogue or external fetches.
- Add/replace focus targets the exact stable exercise key after picker teardown, including long mobile drafts; cancel must not jump to a different exercise.
- Breadcrumbs reflect current owned membership, including archive, ungrouped, missing and moved sessions. Direct routes/reloads preserve access control and no-store APIs.
- Linked activities, library guides, archive/reopen and request retries retain existing behavior after replacing detail dialogs with pages.
- Full-width slider geometry is checked in rendered desktop/mobile layouts rather than inferred from a build or class assertion.

- [x] Contract: fail-first pure URL tests, optional guidanceUrl in immutable exercise JSON, focused synthetic persistence/export compatibility tests on isolated55332.
- [x] Editor: full-width slider layout, personal URL draft input, selection-aware picker close/focus/scroll, unchanged pending/cancel semantics.
- [x] Pages: shadcn breadcrumb primitives, stable setup/session route shells, current owned hierarchy and linked-activity pagination; overview and journal links navigate to pages.
- [x] Acceptance: synthetic desktop/mobile real Auth/API/DB tests for focus, widths, URL persistence/external link, breadcrumbs/direct reload/archives and old flows; independent review.
- [x] Final: lint/typecheck/tests/build, inspect screenshots light/dark/system, docs/ledger/config cleanup/runtime checks. No dev data mutation required.
