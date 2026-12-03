# Photon Geocoding Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans in this existing checkout. Coordinator owns shared contracts and documentation. No Astra.

**Goal:** Stop LifeHint from issuing Mapbox Permanent requests by replacing forward search with Photon.
**Architecture:** Preserve the authenticated search endpoint and persistence model; map Photon GeoJSON into the current result contract. Keep Static Images separate.
**Tech Stack:** Next.js 16.4.2, strict TypeScript, Zod, geo-tz, Vitest, Playwright.
**Spec:** docs/superpowers/specs/2026-11-02-photon-geocoding-design.md

## Global constraints
Preserve existing dirty work and private data. No migrations, new dependencies or credential changes. All search responses stay private/no-store. UI is Norwegian Bokmål. Verify desktop/mobile and light/dark/system. Synthetic fixtures and public geographic test queries only.

## Review focus
- A configured Mapbox token must never cause search requests to Mapbox, including on Photon failure.
- No Mapbox token is required or transmitted for Photon search.
- Unnamed addresses, duplicate address parts, invalid coordinates and malformed provider results are handled explicitly.
- Existing Mapbox provenance remains accepted when editing old places.
- Optional map failures cannot prevent saving a Photon result.

### Task 1: Replace geocoding and integrate provenance
Files: src/server/place-search.ts, src/contracts/index.ts, src/components/place-settings.tsx, tests/place-search.test.ts, tests/place-settings.spec.ts, tests/registration-factor-place.spec.ts.
Interface: searchPlaces(query: string): Promise<PlaceSearchResult[]>; GeocodingSelection.provider accepts mapbox/photon, new searches always return photon.
- [x] Replace Permanent assertions with Photon search, no-key and no-fallback regressions; run and observe expected failure.
- [x] Parse Photon GeoJSON, build stable OSM identities and readable addresses, preserve coordinate/timezone validation and error privacy. Keep preview code separate.
- [x] Update contract, attribution and browser fixtures, cover saving Photon and editing legacy provenance.
- [x] Run focused unit and browser tests, public live Photon smoke check, lint, typecheck and build.

### Task 2: Documentation and review
Files: README.md, docs/api-contract.md, docs/product-spec.md; this plan's ignored .superpowers/sdd/2026-11-02-photon-geocoding/progress.md ledger.
- [x] Document the provider replacement, reasonable use, no credentials for search and separate optional Mapbox preview.
- [x] Review the scoped changes, record actual verification and outstanding limits in this plan and ledger. Leave unrelated work uncommitted.

## Verification — 2 November 2026

`pnpm lint`, `pnpm typecheck` and `pnpm build` passed. `pnpm test`: 344 passed, 215 environment-dependent tests skipped (75 files passed, 36 skipped). Focused Photon adapter tests: 13/13 passed, after four expected RED failures before implementation. Public live `searchPlaces("Oslo")` using the production adapter returned five Photon results without credentials or database writes. Isolated Chrome browser tests: 14/14 passed across place settings, authentication/origin protection and journal place/factor flows. This includes saving Photon provenance when optional map preview fails and preserving an actual saved Mapbox provenance object without another search. Desktop 1440px/mobile 390px, system/light/dark dialog evidence is in ignored `.local/photon-evidence/`.

Independent scoped review found no actionable issue; its minor legacy-provenance coverage suggestion was added. Sandbox network restrictions required running live HTTP, build and browser checks with network/process access. The first browser attempt lacked Playwright's expected binary; the successful run used installed Chrome via process-only `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. No dependencies, stored credentials or database data were changed. Mapbox Static Images remains optional and separately metered; Photon public-service availability remains best effort. Broader LifeHint acceptance is outside this bounded change.

Final screenshot check passed after disabling capture animations (one additional browser test passed). Inspected final mobile light/dark and desktop light/system-dark images: readable attribution, complete controls, no horizontal overflow. All six size/theme combinations passed browser checks. Final `git diff --check` passed.
