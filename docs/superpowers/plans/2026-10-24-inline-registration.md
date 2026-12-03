# Registrering der dagen vises

Approved plan, 24 October 2026. Specification: docs/product-spec.md and the user's eight browser comments.

- [x] Data: one owner-scoped default place, automatic geographic time zones, immutable entry/revision time-zone context, same-owner place versions, safe migration.
- [x] Mapbox: authenticated permanent geocoding and static preview, server-only key, place editor and default controls; move stays into journal context.
- [x] Shared night/day registration on Today and diary date, compact always-visible factors/symptoms/place, independent drafts/saves, navigation guard, legacy redirects.
- [x] Distinct night/day presentation, relevant measurements without duplication, diary date picker, update contracts and documentation.
- [x] Isolated DB tests, provider tests, browser tests, responsive/themes/zoom review, lint/typecheck/build and independent integrated review.

Decisions: both forms visible, night first; standard place proposed for all dates; existing entry including explicit unknown wins, otherwise unambiguous applicable stay then default; conflicting stays require selection. Individual place changes do not change global timezone. Default off/archived retains last profile zone. Address/geographic-place search and personal alias only, no POI catalog. No historical source/snapshot rewrites. Mapbox live acceptance remains outstanding until real permanent-enabled credentials work.

Execution: preserve the existing dirty feature checkout. Coordinator owns shared contracts, manifests, migrations and ledger. Bounded UI and geocoding tasks may run in parallel with backend work. All data and screenshots are synthetic; private evidence goes under .local/inline-registration/.

Verified 24 October 2026: lint, typecheck and production build passed; 221 unit/database tests passed in the isolated test database. A complete 45-test browser run passed, followed by the added historical-stay timezone regression and all four stay/DST cases (5/5). All 46 registered browser cases have passed. Desktop/mobile/system/light/dark, keyboard navigation, native/fallback back protection, midnight and ambiguity were exercised. Actual Chromium zoom 200% passed Today, diary and settings with no overflow/runtime errors. Permanent Mapbox geocoding/static map and real MET/Frost persistence passed with an independent public test location; real OpenAI extraction/review/save/budget/undo passed in a disposable isolated account. Production tracing contains all six geo-tz data files; 31 client JavaScript files contained neither configured server key. The migration was applied additively to isolated test and development LifeHint databases without resetting data. Independent review findings were fixed and covered by regressions. Historical stays expose their saved version's timezone for wall-time display. Existing uncommitted work and historical source snapshots were preserved.
