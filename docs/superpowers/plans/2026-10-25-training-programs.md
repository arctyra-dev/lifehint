# Training programs and structured prescriptions implementation plan

> Agentic workers: bounded coordinated backend and UI work, independent review. No Astra, unsolicited commits or private-data conversion. Root owns shared files, dev migration apply and final acceptance.

Spec: docs/superpowers/specs/2026-10-25-training-programs-design.md

Follow-up: user answered the pending dropset question with own weight/repetitions for every step. Replace new-entry percentage controls with ordered optional kg/repetition steps, preserve earlier saved legacy percentage objects without conversion, and verify save/reload/export/remove/disable on desktop/mobile. No database migration is needed for the typed exercise JSON extension.

- [x] Add fail-first step schema/render regressions, then implement strict new/legacy union and per-step controls.
- [x] Verify real synthetic save/reload, zero/decimal/unknown weight, removal/disable and old summaries; run lint/typecheck/test/build and focused browser acceptance.

## Review focus
- Program ownership, RLS, export/delete and same-owner membership must work through API and DB constraints.
- Program archival must preserve individual session states, counts, old mappings and immutable content while preventing new links.
- Missing prescriptions remain unknown; conditional dropset values cannot leak after disabling. Reordering/replacing an exercise retains the correct draft identity.
- Revision conflicts and request retries cannot duplicate programs or silently move an unintended session.
- Picker must remain one column inside nested dialog at desktop widths; numeric controls fit mobile and support keyboard/focus.

### Backend
- [x] Add failing synthetic schema/DB tests; observe RED.
- [x] Extend workout prescription schema and add program contracts, CLI migration, owner-safe server operations, API and account export. No dev apply by agent.
- [x] Run focused schema/DB GREEN on55332 and report exact migration/interface to root.

### UI
- [x] Build accessible optional numeric controls and conditional dropset fields; display saved values separately from description.
- [x] Add named program sections, creation, membership changes and group/individual archive/restore actions with existing save/guard patterns.
- [x] Make exercise picker one column; preserve full library layout and exercise sharing.
- [x] Real synthetic browser tests for create/group/move/archive/restore, prescriptions, unknown values and one-column picker, including mobile/themes.

### Integration
- [x] Review migration, apply to dev without reset, verify existing private rows unchanged.
- [x] Update product/API/DB docs and private plan ledger; independent review and material fixes.
- [x] Run lint/typecheck/isolated tests/production build and rendered acceptance; remove generated tsconfig changes, verify app3008/worker and stopped3018.
