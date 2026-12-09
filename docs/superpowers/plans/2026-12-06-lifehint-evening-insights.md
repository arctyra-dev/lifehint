# LifeHint Evening Insights Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans and track verification here.

**Goal:** Show what the owner's Garmin nights and journal can support about sleep timing, overnight measurements and next-day energy.

**Architecture:** Compute current cards from an owner-scoped 90-day read using versioned deterministic rules. Render them independently of the historical insight feed. The existing worker and its historical snapshots continue to serve that feed.

**Spec:** [Research report](../../innsikt-research-2026-12-06.md) and [product spec](../../product-spec.md).

## Constraints and review focus

- Use local inputs, Garmin nightly metrics, and the diary night-to convention. Keep private coverage and any actual data out of tracked files. A missing alcohol answer is unknown. Keep retrospective associations descriptive and disease prediction out of scope.
- On the current section, re-read edited/backfilled data on page load and explicit refresh. Avoid sharing values with AI or public caches. Keep the original dated feed and its cursors usable if the current section is unavailable.
- Use practical difference thresholds and check direction under week removal. Show the number of paired observations even when a relationship is not supported.

## Ledger

- [x] Checked which inputs can support each comparison. Each card reports its paired coverage and suppresses a relationship when the thresholds are unmet.
- [x] Proved night-to alignment, missing exposure handling, bedtime across midnight, and suppression of unstable patterns with synthetic regression tests. The comparison checks week holdouts and comparable weekday/weekend groups.
- [x] Added an authenticated current-card response and a comparison and coverage section above historical cards. Verified owner isolation, session requirement, no-store, and day offsets using the isolated test database.
- [x] Lint, TypeScript and production build passed. All 29 targeted analytical and database checks and both browser checks passed. Inspected synthetic renders at desktop and mobile sizes and verified light, dark and system theme behavior.

Ruling: Compute the initial cards at read time — fresh after journal edits or Garmin backfill without expanding the dated worker fan-out. The separate dated feed retains versioned history. The current-card response carries a rule version and comparison dates for verification.

Ruling: Use timing of recorded sleep as the first evening signal when paired coverage supports an earlier/later comparison. Expose the available night-to-energy pairs and alcohol coverage with a link to journal context. Training intensity and multi-day change cards are deferred for this slice.
