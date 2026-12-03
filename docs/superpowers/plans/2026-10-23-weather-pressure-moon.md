# Air pressure and lunar context

User request: add air pressure, moon phase and percentage under the day's weather. Existing stack and source/privacy semantics apply. This is a small extension to the approved app, not a new product flow.

Design: import optional sea-level air pressure in hPa from MET/Frost, preserving missing values. Do not substitute station pressure or QNH. Keep existing four-field weather coverage semantics so historical cloud comparisons retain the same meaning. Display pressure availability separately. Include pressure in weather snapshot identity so newly fetched pressure creates a correct revision.

Calculate moon phase and illuminated percentage in the backend with pinned Astronomy Engine 2.1.19. Reference local noon on the requested calendar date, using the weather/place time zone where known, otherwise the profile time zone. Return calculation source/version/time separately from observed weather. Calculation works even without weather observations; it uses no external API or user coordinates. No health relationship is inferred. No journal/raw data or old weather snapshots are rewritten to add an invented observation.

Alternatives considered: another astronomy API would add network/availability dependencies and possibly another key; a hand-written lunar approximation would require maintaining astronomical accuracy. A maintained local calculation library fits this small contextual display. These implementation choices are the coordinator's defaults within the requested extension.

- [x] Provider pressure: `src/integrations/weather.ts`, `tests/providers-weather.test.ts`; synthetic MET/Frost fixtures, units/invalid/missing checks. Legacy forecast cache gains pressure from stored raw data before cache-hit/304 return without extra requests or changed expiry/coverage.
- [x] Contracts and moon: `src/contracts/index.ts`, new `src/domain/moon.ts`, `src/server/repository.ts`, `tests/moon.test.ts`, `tests/moon-read-model.test.ts`; known phase/illumination and local-date/DST tests, immutable-place and confirmed-stay timezone selection.
- [x] Worker identity and UI: `src/worker/handlers.ts`, `src/components/data-views.tsx`, today/register/history consumers; preserve source labeling, show calculated moon separately and handle old snapshots without pressure. Pressure-only revisions preserve prior snapshots.
- [x] Verification: all179unit/DB tests and26browser tests passed; whole lint/types/production build passed. Desktop/mobile light/dark renders inspected. Independent read-only review found noCritical/Important issues. Live MET pressure retrieval verified; ordinary Frost refresh/persistence/dayview/replay verified, missing station pressure remainsnull. Only LifeHint app/worker restarted; HTTPS smoke passed. Private reports remain ignored.

Limits: lunar phase names categorize the neighborhood of phase events; illuminated percentage is geocentric at the stated local-noon reference, not visibility above the horizon. Historical pressure requires a selected station with that measurement. No health relationship is inferred and existing cloud-analysis coverage remains unchanged.

Sources: [MET forecast format](https://api.met.no/doc/ForecastJSON), [Frost element examples](https://frost.met.no/ex_userquest), [Astronomy Engine API](https://github.com/cosinekitty/astronomy/tree/master/source/js).
