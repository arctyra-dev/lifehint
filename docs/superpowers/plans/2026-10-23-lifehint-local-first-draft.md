# LifeHint Local First Draft Implementation Plan

> Agentic workers: use subagent-driven-development or executing-plans, with the coordinator as the only user contact. All agents may use subagents. Never use Astra without explicit human permission. Read your assigned brief plus AGENTS.md; the coordinator owns this full plan.

**Goal:** A complete locally runnable Norwegian LifeHint PWA with real auth, Garmin, weather, OpenAI text interpretation, both private historical imports and explainable analytics. Speech is deferred by the user as of 2026-10-23.
**Architecture:** Next.js authenticated API and Supabase Auth/Postgres/Vault/Storage/Queues, with a local TypeScript worker and scheduler. No cloud deployment in this plan.
**Tech Stack:** Next.js 16.4.2, React, TypeScript strict, Tailwind, shadcn/ui, Lucide, Supabase, Vitest and Playwright. Stable exact dependency versions and committed lockfile.
**Spec:** docs/product-spec.md, implementing the approved v0.3 discussion and subsequent import/budget decisions.

## Global constraints
- One coordinating agent as user contact, bounded specialist tasks and review, no Astra at any depth without explicit permission.
- Never affect Voysa, shared CLI logins or existing cloud projects. LifeHint dev ports 3008/55321–55324; isolated test DB.
- Public repo: synthetic fixtures only; private inputs/reports in ignored .local; secrets only server-side via secure setup.
- shadcn-first, system/light/dark (system default), Lucide, Norwegian UI, PWA static-only caching. No n8n.
- Real API acceptance and both private imports remain required. Do not claim full completion on mocks.

## Review focus
- Backfill/DST/night-to dates preserve original source and known-at timestamps.
- RLS and same-owner references protect all access paths, including worker jobs, exports and MFA.
- Retry/cancellation/concurrency cannot duplicate data or resurrect deleted data.
- Ambiguous voice input remains a draft; generated output never acquires permissions or invents medical facts.
- Import hours.minutes, spreadsheet fractions and rolling/overnight HRV are not conflated.

### Task 0: Foundation and execution control
- [x] Persist specification/plan/rules, isolated feature branch and first commit.
- [x] Pin/install dependencies; set common contracts and shadcn primitives.
- [x] Configure local/test Supabase isolation, safe setup/stop/type commands, CI/local verification and durable progress ledger.
- [x] Secure own-OpenAI-key selection and local storage through the coordinator; Garmin and Frost privately configured and verified.
- [x] Verify empty checkout setup and no impact on Voysa.

### Task 1: Data, auth and vertical API
- [x] Email OTP/allowlist/profile, sessions, optional TOTP and local admin recovery, recent identity for sensitive actions.
- [x] CLI-created migrations, all v0.3 data domains, RLS and same-owner references, private queues/Vault.
- [x] Typed API for day/night CRUD and revisions, places/stays, history/dashboard/profile, source status, export/delete and jobs.
- [x] Tests: anonymous/other-user/owner reassignment, foreign references, stale revisions, MFA, cancellation and data deletion.
- [x] Verify login → energy entry → reload and independent task review.

### Task 2: Product UI and manual recording
- [x] Responsive app shell: I dag, Historikk, Innsikt, Meg, Registrer.
- [x] System/light/dark theme, shadcn registry-first primitives, Lucide, accessible forms/errors/empty/loading states.
- [x] Day/night dates, calendar/I gar, energy, notes/factors/symptoms/events, receipts/edit/undo and concurrent edit handling.
- [x] Places/favorites/one-off/stays and imported health/profile/archive views.
- [x] Verify desktop/mobile and theme against accepted concept family; review the task.

### Task 3: Garmin, weather and worker pipeline
- [x] Personal token exchange, data-specific adapters and private normalized persistence.
- [x] Durable queue, worker scheduler, paging, cursors, retry/backoff, seven-day refresh, target 90-day backfill subject to actual API access.
- [x] MET/Frost adapters with source attribution, caching, historical/current type separation and coverage; places remain private.
- [x] Tests: retry/idempotency, token failure, job interruption, disconnect during import, missing weather and revised source data.
- [x] Coordinator verifies real Garmin and weather; no undocumented lifestyle endpoints; review the task.

### Task 4: Historical import
- [x] Private prototype and sheet exports, dry-run-first CLI import, owner mapping/import batches/source provenance and reconciliation report.
- [x] Prototype split into profile/goals/preferences/activities/conditions/regimens/labs/injuries/symptoms/archive.
- [x] Sheet year 2026 preserving original; hours.minutes duration; spreadsheet fractions separately; overnight HRV distinct from uncertain rolling average.
- [x] Conservative cross-source activity/night matching, explicit override > Garmin > comparable spreadsheet source; uncertain fields retained without guessing.
- [x] Verify both real imports and replay idempotency, source counts/values/units and review.

### Task 5: Voice and OpenAI
- [x] Own OpenAI key securely saved locally; live Norwegian technical-text extraction through the application adapter passed without health data or database writes.
- [x] Own securely saved key, consent controls, typed capture and gpt-5.6-terra Structured Outputs. Speech recording is deferred by the user.
- [x] Validated auto-save/partial drafts/clarification/receipt/undo, no hallucinated scales/doses/diagnoses, date/negation checks.
- [x] USD10/month concurrency-safe reservations and usage, bounded inputs, no sensitive logs, store:false, audio deletion <=24h.
- [x] Tests: duplicate request, ambiguous date/location/night, negation, unavailable mic/model, budget and late response after edit/delete.
- [x] Verify real text interpretation through persisted records, budget settlement and undo on a disposable integration identity in the isolated test database; speech/transcription acceptance is deferred.

### Task 6: Analytics and integrated timeline
- [x] Backend calculations: previous 42-day median/variation, >=21 valid samples, coverage, trends and comparable context.
- [x] Versioned snapshots and dependency invalidation for revised/backfilled inputs.
- [x] OpenAI explanations of bounded computed data with verifiable facts/source references and template fallback.
- [x] History filters, per-unit chart panels/gaps and explanation drilldown; never disease prediction.
- [x] Tests: missing/no future data, baseline limits, reanalysis/known-at leakage, stale jobs and cached unchanged summaries; review.

### Task 7: PWA, privacy and local handoff
- [x] Manifest/icons/static-only worker/install/update flow, export/disconnect/delete including raw/revisions/AI traces.
- [x] Full test/build/lint/type and browser desktop/mobile/theme checks; independent integrated review.
- [x] Real Garmin, OpenAI, weather and both imports documented privately; synthetic demo needs no provider keys.
- [x] README startup/stop/restart/recovery, technical job/provider status and known actual source limitations.
- [x] Final requirement-by-requirement audit. All required acceptance items for the local draft are proven; speech remains explicitly deferred.

## Execution defaults
Local Node worker replaces cloud Cron/Edge transport for this draft. Local mail inbox replaces production SMTP. Demo/test users isolated from private real-user records; independent fixtures never call live providers. No push/deploy/domain purchase in this plan. Missing external credentials are blocked acceptance items while independent implementation proceeds.

## Verification checkpoint, 2026-10-23

Local checks pass with 165 unit/database tests, 23 browser tests, lint, TypeScript and the refreshed production build. Browser acceptance includes actual local email OTP, TOTP enforcement, journal revisions/undo, exported file contents and full synthetic account deletion with late-worker rejection. It also verifies system-theme changes, explicit theme persistence, masked Garmin-key retry, a real waiting-worker/controller transition preserving unsaved fields, and Chromium manifest installability. Desktop/mobile render review and integrated independent code review completed. Both private imports and replay/value/unit reconciliation were verified separately; source reports remain private. Native OS installation is a user/device handoff, not an automated acceptance claim.

Clean checkout verification passed using committed files without private inputs: frozen dependency installation, type generation/check, production build and the documented local setup against the preserved LifeHint backend. Actual Docker publications are explicitly bound to 127.0.0.1 and checked after startup; the network-default workaround alone proved insufficient on Docker Desktop. Both LifeHint stacks were corrected without changing Voysa containers.

Real Garmin Personal acceptance passed through the app, Vault and ordinary worker pipeline: full 90-day initial import, activities and subsequent seven-day refresh. Source values, units, sleep times/stages, activities and provenance were reconciled against the stored API responses; the refresh preserved record counts and source identities. Garmin rate-limit backoff was exercised and respected. Token exchange now follows Garmin's bare-JWT response, and weight import uses the documented range envelope without importing neighboring-day context.

Real MET retrieval and Frost historical weather passed. A user-confirmed historical stay produced observations through the normal worker, database and day view; repeated retrieval preserved the snapshot count. Observation bounds and attribution are retained. Missing cloud cover remains unknown, and temporal coverage counts occupied hourly slots independently of station/sample density.

The own OpenAI key is securely configured locally. Live Norwegian technical-text extraction, worker persistence, budget settlement and undo passed on a disposable integration identity in the isolated test database, without personal health data. Speech is deferred by the user. All required live integrations and both private imports are now verified for the first local draft.

## Refinement pass, 2026-10-23

- [x] Remove recording controls from the current draft; keep optional text interpretation and existing manual day/night registration.
- [x] Review existing Norwegian copy across registration, overview, history, insights and settings. Use plain language, specific actions and honest empty/error states.
- [x] Resolve verified usability defects encountered in these flows without changing the product architecture.
- [x] Verify relevant interactions, desktop/mobile themes, full local checks and an independent review before the joint product walkthrough.

## Innsikt research, 2026-12-06

- [x] Reviewed the current Insights UI, analytical rules, versioning and refresh scope against primary research. Recommendations and verification criteria are in [the research report](../../innsikt-research-2026-12-06.md).
- [x] Audited private coverage locally and implemented the first supported evening/night/day cards. See the [implementation ledger](2026-12-06-lifehint-evening-insights.md).
- [ ] Evaluate rules chronologically before enabling multi-day change cards.

## Logoalternativer, 2026-12-09

- [x] Utarbeidet ti redigerbare SVG-forslag med utgangspunkt i pulsmerket og LH-monogrammet. Lokal oversikt og SVG-pakke ligger i `.local/lifehint-logoer/`.
- [x] Kontrollerte at alle ti SVG-er rendrer i 26, 34 og 96 px. Inspiserte oversikten på lys og mørk sidefeltbakgrunn og kontrollerte innholdet i ZIP-pakken.
- Lint og typesjekk besto. Vitest rapporterte 424 beståtte og 237 hoppet over. Turbopack-bygget ble avsluttet etter at kompileringen stoppet opp, og Webpack rapporterte `EPERM` ved oppretting av en generert mappe.
- [x] Laget en ny runde med ti kombinasjoner av symbol og ordmerke etter visuell tilbakemelding. Inspiserte lys og mørk presentasjon, verifiserte fargeskift og vektorkonturer i hver SVG, og kontrollerte at pakken inneholder alle ti. Leveransen ligger i `.local/lifehint-logoer-runde-2/`.
- [x] Utarbeidet seks varianter av Fold, med originalen som referanse. Inspiserte lys og mørk presentasjon og verifiserte SVG-ene i full størrelse og ved 34 px høyde. Oversikt og verifisert ZIP-pakke ligger i `.local/lifehint-fold-varianter/`.
- [x] Tok i bruk valgt variant Fold Kobber i sidefelt, mobilhode og innlogging. Oppdaterte favicon, Apple-ikon, PWA-manifest og det statiske ikonlageret.
- [x] Verifiserte lys og mørk systemvisning på skrivebord, lys visning på mobil og mørk innlogging. Lint, typesjekk, produksjonsbygg og åtte PWA-nettlesertester besto. Vitest rapporterte 425 beståtte og 237 hoppet over.
- [x] Oppdaterte forhåndsvisningen på port 3008 og bekreftet nytt ordmerke, favicon og Apple-ikon i innloggingen samt begge PNG-ikonene og PWA-manifestet. Bygde også standardbygget for senere lokal oppstart.
- [x] Opprettet [LifeHints designreferanse](../../../design.md) med dagens designverdier og bruksveiledning for Fold Kobber som aksentpalett. Kontrollerte YAML, farger mot CSS og SVG, beregnede kontrastpar og lokale lenker.
- [x] Gjennomgikk elleve appvisninger og utvalgte dialoger med syntetiske data på lyst skrivebord og mørk mobil. Kontrollerte kontrast for foreslåtte fargepar og lagde en visuell skisse i `.local/fold-accent-review/`.
- [x] Gjennomførte den godkjente [Fold Kobber-planen](2026-12-09-lifehint-fold-kobber-ui.md) med gradienter, myke skygger, varme flater og kobbermarkør i Måletrender. Bekreftet oppdatert forhåndsvisning på port 3008.

## Privat publisering, 2026-12-09

- [x] Klargjorde innlogging med e-postkode for to forhåndsopprettede profiler og Resend via Supabase SMTP. [Publiseringsplan og verifikasjon](2026-12-09-lifehint-private-publishing.md).
- [ ] Verifiser skyinnlogging, dataisolasjon og Edge-køarbeideren på det dedikerte publiseringsoppsettet.

## Innstillinger, 2026-12-10

- [x] La til fem direktelenker under Innstillinger i sidemenyen på skrivebord. Ga «LifeHint som app» en egen seksjon og forkortet tekstene for installering og oppdatering.
- [x] Forenklet Garmin-kortet, fjernet manuell værhenting og KI-forbruk fra innstillingene, og endret etiketten til «Kjønn». Fjernet oppsett for nye autentiseringsapper i appen.
- [x] Verifiserte eksport av egne opplysninger, utlogging og bekreftet kontosletting fra «Dine data» mot isolert Supabase med egne syntetiske kontoer. Kontrollerte at slettingen lot den andre kontoen beholde opplysningene sine.
- [x] Kontrollerte seksjonslenker med tastatur, Garmin-tilkoblingens ulike tilstander, appoppdatering og utseende på lyst skrivebord og mørk mobil. Verifiserte innlogging med en eksisterende autentiseringsapp mot isolert Supabase.
- [x] Bygde produksjonsversjonen med Webpack og bekreftet at Innstillinger svarer i den lokale forhåndsvisningen på port 3008.
- Bredere tester av dagbok og nattregistrering fikk henholdsvis en nettverksfeil ved ny innlasting og tidsavbrudd. De målrettede innstillingstestene besto.
- [x] La «Utseende» og «Steder» i samme kortkolonne ved siden av «Min profil» på skrivebord. Kontrollerte avstanden mellom kortene ved 1254 px og leserekkefølgen ved 320 px. Alle sju nettlesertestene for innstillinger og steder besto.

## Sesjonsoppstart, 2026-12-10

- [x] Målte seks innloggede omlastinger av «I dag» i Stockholm før endringen. Medianen fra omlasting til begge registreringsfeltene var synlige, var 1,37 sekunder.
- [x] Lot private sider starte med sesjonsvisningen fra den eksisterende serverkontrollen. Testet at serveren sender det avgrensede sesjonsobjektet først etter godkjent innlogging og tofaktor. Klienten henter ny sesjon ved eksplisitt oppdatering, og ved utlogging forlater den den private siden med full sidenavigering.
