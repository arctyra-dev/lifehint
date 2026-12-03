# Expandable training slider ranges

User authorizes lower starting slider maxima with optional expansion to retain precision. Coordinator choice: sets/rounds10, reps30, work/rest120 seconds, exercise duration/AMRAP1800 seconds. Preserve current hard limits and interaction steps. No database/API/data migration or numeric conversion.

Use a shared range-level helper: start at the configured initial maximum, double until the existing hard limit, with final level exactly the hard limit. A selected higher value fits in the first sufficient level and never gets clamped or silently confirmed. Expanded UI ranges stay stable during dragging; expand/shrink changes only local UI state. Shrink is available only when the previous level accommodates the current value. Pending controls remain inert. Format switches and unknown/zero semantics remain unchanged.

Review focus: unknown/zero/off-step values, initial high values, repeated cap expansion, no shrinking across selected value, drag stability, disabled controls and no extra persistence/requests from range changes.

- [x] Pure fail-first range behavior and selected/unknown render tests; shared slider implementation and call-site limits.
- [x] Synthetic desktop/mobile browser acceptance for expand/shrink, keyboard/pointer value, pending and save/reload; existing workout regressions.
- [x] Independent source review, lint/typecheck/tests/build, visual/theme verification, docs/private ledger/config cleanup/runtime checks.
