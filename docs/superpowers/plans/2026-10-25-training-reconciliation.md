# Reviewed legacy training reconciliation

User authorized named cloud-project inspection through Supabase CLI and sorting imported training archive rows into the new workout templates. Remote access is read-only through explicit --project-ref, never repository linking or cloud writes. Private snapshots/plans/reports stay in ignored .local/training-reconciliation.

- [x] Compare remote source rows with owned local original identities/content. Freeze the full source collection membership/revisions/hashes.
- [x] Build deterministic week/session templates with ordered exercises and source-preserving text. Skip whole groups with ambiguous order, changed sources or unsupported values. User explicitly chose to leave ambiguous rows under review.
- [x] Apply reviewed plans atomically under the owner lock, with versioned validated mapping receipts, idempotence and duplicate-source protection. Preserve all raw/clinical records. No Garmin links or inferred executions.
- [x] Project review status only from a validated receipt plus matching owned source revision/hash/identity and actual immutable target content/index. Invalid proof brings the source back into review.
- [x] Verify synthetic domain/DB/browser regression, private dry-run/apply/replay, source invariance and counts. Coordinate shared files/build slot with Implementer v2; no manifest/env changes.

Reuse workout_templates.exercises and private.request_receipts; no schema change. New domain/server/CLI units are legacy-workouts.ts, workout-reconciliation.ts and reconcile-training.ts. Extend ClinicalRecord.reviewedMapping and getProfile additively. Existing account export already includes all source/target/receipt tables.

Review focus: duplicate order is never resolved by IDs; null is not zero; text units stay literal; malformed/stale/cross-owner receipts cannot hide sources; retry/concurrent plans never create extra templates; archived immutable targets still prove the mapping.

Verification 2026-10-25: full isolated unit/DB suite 360/360; production browser regression 28/28 (real synthetic Auth/API/DB mapping, training flows, health profile, desktop/mobile/themes); typecheck and isolated production build passed. Independent fresh gpt-6.1-sol review clean. Private dry-run, fresh remote snapshot comparison, reviewed apply/replay and complete source-row invariance checks are recorded only in ignored reports. Ambiguous source content remains under review by explicit user choice. No schema change, cloud writes or automatic execution links.
