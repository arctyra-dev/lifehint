# Workout formats implementation plan

> Agentic workers: bounded backend and slider components, root editor/browser/integration, independent review. No Astra, unsolicited commits, shared manifest/env changes or private conversion.

Spec: docs/superpowers/specs/2026-10-25-workout-formats-design.md

## Review focus
- Missing slider values/rest must not become min/zero on render, focus or save. Pending sliders must be inert, including keyboard/pointer.
- Session-wide AMRAP/interval fields must not coexist with contradictory per-exercise sets/duration. To-failure must not coexist with a fixed rep count.
- Format switches preserve in-memory drafts while serializing only the selected format. Old immutable snapshots/hashes remain unchanged.
- Nested program creation must retain the parent draft, return focus, select new program exactly once and survive API retry/cancel.
- Migration must keep all existing audit branches, immutable content, ownership, RLS, export/delete and legacy reconciliation behavior.

- [x] Backend: fail-first schema/DB tests, typed formats/repetition mode, CLI migration/server projections, guarded isolated migration/test; root dev apply after review.
- [x] UI: fail-first optional slider/prescription render cases; format controls/summary and pending semantics; root integrates editor, dropdown and previews.
- [x] Real synthetic Auth/API/DB browser acceptance on desktop/mobile/themes for sliders, modes, nested creation, saved formats, conflicts/pending and old flows.
- [x] Independent integrated review, docs/private ledger, lint/typecheck/full tests/build/rendered acceptance, generated config cleanup and runtime checks.
