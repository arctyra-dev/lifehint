# Training overview card refinement

User authorized seven concrete browser comments on /training. Direct implementation within that specification; no additional product approval is needed.

## Behavior

- Title, version badge and subtle icon archive/restore share the card top line. Remove overview membership selector and separate open/archive button row. Card is a native stretched link to existing workout detail, with independent accessible archive control.
- List displays a compact current-version exercise preview (first4 in display order, count of remaining exercises). Include known planned sets/repetitions/kg/duration/dropset; unknown fields stay absent. Legacy source facts remain explicitly source-labelled and never converted into structured doses. Exclude descriptions/private guidance URLs/catalogue identifiers from the summary projection.
- Setup header toggles its panel with pointer and keyboard, initially expanded. Dedicated create/rename/archive controls remain independent and do not toggle. Header archive becomes a subtle upper-right icon with accessible name and tooltip. History appears after the workout cards. Collapsing is transient UI state; no database/version mutation or browser storage.
- Same behavior in the standalone setup page. Preserve active/archive filtering, version provenance, revision/idempotency and original personal data. No schema, migrations, manifest, lockfile or environment changes.

## Tasks and ownership

- [x] Bounded backend worker: optional WorkoutTemplateSummary.exerciseCount:number and exercisePreview:{name,details}[], max4. Pure domain/workout-preview.ts handles source/typed presentation without inference. listWorkoutTemplates produces previews in the same existing query, no per-card fetch. Fail-first unit/isolated DB tests; do not edit UI/shared configuration.
- [x] Coordinator: compact card composition, icon controls, native stretched link, accessible setup collapse, history bottom; use existing shadcn/Radix primitives. Fail-first focused rendered/browser acceptance with synthetic test users only.
- [x] Update old browser assertions for intentionally removed membership selector/buttons while preserving server membership API regression coverage. Verify desktop/mobile, keyboard, source and structured preview, archived restore, independent header actions, normal/modifier card link behavior, failure state and themes.
- [x] Independent review; pnpm lint, typecheck, relevant isolated tests, production build and real browser acceptance. Keep app3008/worker, stop temporary3018. Evidence/ledger .local/training-overview-cards/. Preserve existing dirty checkout and all unrelated work. No commits/push/deploy.

## Verification notes

Installed Next server/client guide from previous pass remains applicable. Searched official shadcn Radix Collapsible/Card docs; compose accessible buttons/content through bundled radix-ui and existing Card/Tooltip/Button. Browser plugin skill is absent, so use existing guarded Playwright workflow with installed Chrome and isolated LifeHint55332/3018. Screenshots/evidence stay ignored or in the authorized visualization directory.
