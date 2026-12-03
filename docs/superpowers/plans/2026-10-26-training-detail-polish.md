# Training detail polish implementation plan

**Goal:** Implement the user's eight concrete browser comments, including confirmed detail-only workout archiving.
**Architecture:** Reuse existing shadcn DropdownMenu for version selection from the version badge, Tooltip/Button for subtle controls, and existing pointer/keyboard order handling. No database or API contract changes.
**Spec:** Browser comments in the coordinator conversation, 2026-10-26; confirmation that workout archive/restore belongs only on the detail page.
**Execution:** Inline, using executing-plans; one bounded independent final review. Preserve unrelated dirty checkout, app3008/worker, shared environment and manifests. Synthetic tests on55332/3018 only. No commits or deployment.

## Tasks
- [x] Update overview render assertions and exercise render assertions first. Verify failure. Move program rename next to title as an accessible icon; remove counting explanation and workout card archive controls. Retain program archive controls. Keep card as native link.
- [x] Move version selection into a badge-triggered radio menu; retain current/historical/original navigation and pagination/error recovery. Add detail-only archive/restore using existing revision/idempotency request hook and independent pending/error state. Verify with synthetic browser flow, including failure/retry, history, persistence and restore.
- [x] Remove visible exercise arrow controls; retain grip pointer/touch/keyboard support, reduce visual grip weight. Move guidance controls into heading before grip, keep labels/tooltips and safe links. Add decorative semantic icons to prescription attributes while preserving numeric units and accessible meaning. Check long titles/mobile and read-only previews.
- [x] Adapt existing intentional UI regression selectors. Run lint, typecheck, relevant tests, build and production browser regression. Inspect desktop/mobile light/dark/system; independent review. Record exact evidence in .local/training-detail-polish/progress.md. Stop temporary test server only.

## Review focus
Badge menu must navigate to selected immutable content and still reach older pages/original source; archive requests must preserve revision/idempotency and visibly recover without losing viewed content; icon-only controls must keep accessible names and independent header collapse behavior; long titles and guidance+grip fit mobile; removed visible arrows must not remove keyboard/touch reordering.
