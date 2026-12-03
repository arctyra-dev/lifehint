# Training workspace implementation plan

> Bounded backend order and card UI agents; coordinator owns slider/navigation/integration, shared development migration and verification. No Astra, manifests/env/lock changes, private conversion, reset, commits or deployment.

Spec: docs/superpowers/specs/2026-10-25-training-workspace-design.md

## Review focus
- Reordering never rewrites immutable exercise content or invalidates original-index reconciliation proofs. Exact permutations, stale revisions, idempotency and same-owner access need DB/API coverage.
- Drag handles support pointer/touch/keyboard, cancellation, focus retention and pending guards; guidance links/disclosures must not start drags.
- Faithful source display retains original notes and unknown values; no inferred prescriptions or silent conversions.
- Menu reflects current owned setup/session path after direct navigation, archived or ungrouped sessions, without storing personal names in browser storage.
- Icon range controls keep accessible next-limit names and clear geometry without changing numeric/range semantics.

- [x] Backend: fail-first strict schema/service/DB order tests, CLI-created nullable metadata migration and scoped API branch; isolated DB verification, root independent review/guarded dev apply.
- [x] Cards: compact inline numbering/prescription/source layout, stable original-index sorting, pointer/touch/keyboard/cancel/focus support, read-only previews, meaningful pure/render tests.
- [x] Coordinator: compact plus/minus beside track; hierarchical Training navigation, current path and mobile access; page order persistence/error/retry/conflict integration.
- [x] Real synthetic Auth/API/DB desktop/mobile acceptance and old training/overlay regressions; independent integrated review; full lint/typecheck/tests/build and screenshot critique.
- [x] Product/API/DB docs, private ledger, generated config cleanup, runtime verification and final report.
