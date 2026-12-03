# Registrering og helseprofil Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Gjøre registrering enklere med relevante natt-/dagfaktorer, sted i overskriften og tydelig KI-inngang, og gjøre helseprofilen ryddig og redigerbar uten tap av historikk.

**Architecture:** To delarbeider med en felles sluttkontroll: registrering og helseprofil. Gjenbruk dagens journal-, capture-, kliniske record- og revisjonsmodeller. Skill redigeringsutkast fra lagring; hold private klassifiseringsforslag utenfor offentlige dokumenter.

**Tech Stack:** Next.js App Router, strict TypeScript, React, shadcn/ui, Zod, PostgreSQL/Supabase, Vitest og Playwright; eksisterende OpenAI- og Mapbox-integrasjoner.

**Spec:** `docs/superpowers/specs/2026-10-24-journal-health-refinement.md`. Baseline: `docs/product-spec.md`, `docs/superpowers/plans/2026-10-23-lifehint-local-first-draft.md` og ferdig forrige pass i `2026-10-24-inline-registration.md`. Den nye spesifikasjonen utvider tidligere skrivebeskyttet helseprofil; den øvrige baseline videreføres.

## Global Constraints

- App name LifeHint. UI language Norwegian Bokmal. System/light/dark theme with system default.
- No n8n. No Astra. No disease predictions, automatic diagnoses or treatment changes.
- Health data, places, audio and API responses must not be placed in browser offline caches, localStorage or shared CDN caches.
- Every personal row needs ownership, RLS and same-owner foreign references.
- Missing is not zero or no. Day and night-to dates are distinct.
- Tests must use a separate LifeHint test database. Never reset development data as part of verify.
- New migrations must be created with the installed Supabase CLI. Only the coordinator applies migrations to the shared development database.
- Bevar eksisterende arbeidsendringer. Ingen taleimplementering, ny klinisk analyse, treningsplanmotor eller løpende import i dette passet.

## Review Focus

1. Et gammelt nattnotat med alkohol eller egendefinerte faktorer må kunne redigeres uten tap selv om nye forslag er forskjellige (oppgave 1).
2. Langt stedsnavn, ukjent sted eller arkivert historisk sted må virke fra overskriften på mobil og med tastatur (oppgave 2).
3. KI-svar som kommer etter en manuell endring eller et datobytte må ikke overskrive feil utkast eller kortnotatet (oppgave 3).
4. En allergitest, en faktisk allergi og et gammelt treningsopplegg må ikke feilklassifiseres eller forsvinne ved fjerning av Arkiv (oppgave 4–6).
5. To samtidige profilredigeringer eller en ny kjøring av historisk import må ikke overskrive hverandre eller annen eiers data (oppgave 4–5).

## Ansvar, leveranser og rekkefølge

Koordinatoren fører faktisk fremdrift og dokumentasjon i `.local/journal-health-refinement/progress.md`, eier delte kontrakter/migreringer og rapporterer til brukeren. Oppgave 1–3 leverer registreringsdelen; 4–6 leverer helseprofilen. Disse kan gjennomføres som avgrensede delarbeider, med koordinert kontrakteierskap. Oppgave 7 kontrollerer den integrerte appen. Ingen sjekklister merkes ferdige på grunnlag av planen alene.

## Oppgave 1: Forskjellige faktorforslag for natt og dag

**Filer:** `src/contracts/index.ts`, ny `src/domain/factors.ts`, `src/components/factor-picker.tsx`, `src/components/entry-form.tsx`, uttrekkskonteksten i `src/worker/handlers.ts`. Tester i ny `tests/factors.test.ts` og eksisterende capture-/registreringstester.

**Grensesnitt:** `FactorDefinition` utvider dagens code/label/group med `periods: EntryKind[]`. `factorSuggestions(kind: EntryKind): FactorDefinition[]` brukes av både UI og KI. Lagrede `FactorLog` beholder format og stabile koder; periodene styrer forslag, ikke sletting eller et absolutt registreringsforbud.

- [x] Skriv regresjoner: alkohol finnes blant dagforslag, ikke vanlige nattforslag; natt foreslår toalettbesøk; gammel nattfaktor og egendefinert faktor beholdes ved ny lagring; ubesvart blir ikke nei.
- [x] Behold dagens dagkoder. Bruk eksisterende `restless_sleep` og `light_bedroom` om natten; legg til `night_toilet`, `bedroom_noise` og `bedroom_temperature`. Egendefinerte faktorer er fortsatt tilgjengelige i begge perioder. Historiske faktorer vises også utenfor foreslått periode.
- [x] La KI bruke den samme periodedefinisjonen. «I går kveld» fra en nattbeskrivelse kan foreslås på forrige dag, men krever gjennomgang dersom det berører en annen registrering; opprett aldri en kopi på natten.
- [x] Kontroller datokoblingen eksplisitt med syntetisk dag D−1/natt D. Behold historiske analyser og eksisterende kontrakt for tidsforskyvning; nye statistiske analyser er utenfor passet.
- [x] Kjør relevante faktorer-/capture-tester og vurder endringen før neste oppgave.

## Oppgave 2: Én stedbadge i hver overskrift

**Filer:** `src/components/journal-registration.tsx`, `src/components/entry-form.tsx`, ny `src/components/registration-place-control.tsx`, eksisterende `place-settings.tsx` / `stay-editor.tsx`, relevante CSS-regler. Utvid `tests/inline-registration.spec.ts` og steds-/oppholdstestene.

**Grensesnitt:** Én periode-eid `RegistrationDraft` med dato, kind, vurdering, notat, faktorer, symptomer og gjeldende `RegistrationContext`. Både overskriftsbadge, form og KI leser samme kontekst. `RegistrationPlaceControl({context, places, onChange, onPlacesRefresh})` skriver bare til dette utkastet; opphold har fortsatt en egen lagrehandling.

- [x] Skriv nettleserregresjoner for standardsted, eksplisitt ukjent, motstridende opphold, arkivert historisk sted og langt stedsnavn ved mobilbredde.
- [x] Flytt badge til høyre for natt-/dagoverskriften. Fjern den gamle Sted-seksjonen og dens synlige tilleggsknapper. Bruk knappesemantikk, tydelig fokus og navn som «Endre sted for natten».
- [x] Legg stedsvalg, «Sted ikke oppgitt» og sekundære valg for nytt sted/opphold med tidsrom i dialogen bak badgen. Standardadministrasjon blir i innstillinger. Behold Mapbox, favoritter og alle regler for tidssone, stedversjon, historikk og separate opphold.
- [x] La lange navn forkortes visuelt med fullt tilgjengelig navn; tillat kontrollert linjebryting på smal skjerm. Avbryt i dialogen skal ikke endre valgt sted.
- [x] Verifiser at åpning alene ikke skriver data, at dato står fast ved stedsbytte og at lagring av natt bevarer dagsutkastet.

## Oppgave 3: Beskrivelse til KI og eget kortnotat

**Filer:** `journal-registration.tsx`, `entry-form.tsx`, `text-capture.tsx`, `src/server/captures.ts`, capture-ruter/worker og delte kontrakter. Nye regresjoner i `tests/journal-ai-draft.test.ts` og relevante nettlesertester.

**Grensesnitt:** Utvid capture-forespørselen med `mode: "draft" | "auto"`; eksisterende klienter beholder nåværende oppførsel. `draft` lagrer tolking/utkast, aldri journalfelter. `auto` er bare tillatt når eksisterende samtykke og autoLog er aktive. KI-forslag knyttes til capture-id og frosset dato/kind/stedversjon/tidssone. Manuell lagring kan referere til gjennomgåtte capture-items; journalendring, item-status og kvittering registreres atomisk med forventet revisjon og idempotent request-id.

- [x] Skriv tester for uendret kortnotat, motstridende faktor, forsinket KI-svar, endret sted/dato, to samtidige lagringer, retry og angre. Medisinske opplysninger skal fortsatt stoppe for kontroll.
- [x] Vis «Beskriv natten» / «Beskriv dagen» først når tolking kan brukes, med «Fyll ut med KI». Fjern trekkspillet «Skriv med egne ord». Behold manuelle badges og vurdering; «Kort notat» vises som et lite, valgfritt felt, med eksisterende maksimum på 8000 tegn.
- [x] Slå sikre forslag sammen med samme periodeutkast. Nye faktorer/symptomer kan legges til; en annen verdi enn et manuelt endret felt krever avklaring. Ikke erstatt manuell tekst, verdier eller avkrysninger fordi et gammelt KI-svar kommer sent.
- [x] Når autoLog er aktivt, bruk tydelig handling «Tolk og registrer». Serveren må kontrollere revisjon; uløste eller lokale manuelle konflikter går til gjennomgang. Ikke tilby automatisk lagring mens klienten har overlappende ulagrede felt uten å gjennomgå dem. Ingen skjult separat lagring av hele skjemaet.
- [x] Kortnotatet sendes ikke automatisk til tolking. KI kan foreslå en datospesifikk notattekst fra beskrivelsen, som brukeren kan velge inn, uten å erstatte eget notat eller opprette nye gjenbrukbare kategorier.
- [x] Behold samtykke, kvittering, avklaringer, angre, sletting av tolket tekst og navigasjonsvarsel. Etter en lagring skal den andre periodens manuelle tekst og KI-utkast fortsatt være intakte. Uten KI vises manuelle felt og kortnotat som hovedflyt.
- [x] Kjør ekte OpenAI-prøve med syntetisk tekst i isolert testbruker: forslag → gjennomgang → lagring → kvittering → angre. Ikke aktiver tale.

## Oppgave 4: Skrivbar, typet helseprofil med revisjonskontroll

**Filer:** `src/contracts/index.ts`, ny `src/domain/health-records.ts`, ny `src/server/health-records.ts`, `src/server/api.ts` og `src/server/repository.ts`; CLI-opprettet migrering. Nye `tests/health-records.test.ts` og `tests/health-records-db.test.ts`. Endepunktene legges i eksisterende catch-all-dispatch via `src/app/api/[...path]/route.ts`, uten en ny parallell rutestruktur.

**Grensesnitt:** Behold `clinical_records` og hovedtypene condition/regimen/lab/goal/preference/archive. Legg til validert underkategori for regimen (`medication`, `supplement`) og preference (`food`, `training`), samt eksplisitt gjennomgangsstatus for uavklart innhold. Andre eksisterende datafelt og rå detaljer bevares. `POST /api/health-records` oppretter; `PATCH /api/health-records/[id]` krever `expectedRevision`. Serveren utleder eier; feil revisjon gir 409 uten overskriving. Profilvisningen eksponerer revisjon og gjennomgangsstatus.

- [x] Definer diskriminerte Zod-kontrakter per hovedtype med felles navn, notat og valgfri dato. Behold tall/tekstverdier, operator, enhet og kjente datoer i prøvesvar; dose, enhet, hyppighet og inntakstid i medisiner/tilskudd. Ingen oppdiktede normalområder, doser eller datoer.
- [x] Skriv isolerte databasetester: kun egen eier kan lese/skrive; fremmed id avvises; samtidig redigering gir én vinner og én 409; førverdi og known-at kan rekonstrueres. Test gammelt JSON uten underkategori og ukjent dato/enhet.
- [x] Opprett additiv migrering med installert CLI for revisjonsnummer og nødvendige validerings-/eierkrav. Gjenbruk `source_revisions` og eksisterende kliniske revisjonstrigger; ikke lag et parallelt revisjonsarkiv. Ingen endring av originalt source-provider/external-id ved manuell retting.
- [x] Implementer eierskapsavgrenset tjeneste og autentiserte no-store-ruter. Nye manuelle oppføringer får servergenerert kildeidentitet. Autorisasjon følger eksisterende server-/RLS-mønster, ikke brukerinnsendt eiermetadata.
- [x] Sikre at engangsimport ikke overskriver etterfølgende manuelle endringer: bruk eksplisitt manuell overstyring/konfliktmarkering, behold den opprinnelige importidentiteten og legg senere avvik frem for gjennomgang.
- [x] Test migrering og tjenester i isolert LifeHint-testdatabase før koordinatoren eventuelt legger migreringen på utviklingsdatabasen. Ingen nullstilling og ingen hard sletting innføres i denne oppgaven.

## Oppgave 5: Gjennomgå og sorter eksisterende helseopplysninger

**Filer:** Ny `src/domain/health-classification.ts`, nytt `scripts/reconcile-health-profile.ts`, eksisterende `scripts/import-private.ts` ved behov for replay-beskyttelse; syntetiske klassifiserings-/importtester. Privat forslag/rapport under `.local/journal-health-refinement/`.

**Grensesnitt:** `classifyHealthRecord(record)` returnerer foreslått hovedtype/underkategori, begrunnelse og `needsReview`; funksjonen stiller aldri diagnoser. CLI kjører dry-run som standard. Apply krever en eksplisitt gjennomgått plan for én forventet eier, forventede revisjoner og stabil plan-id; gjentakelse skal ikke flytte data igjen.

- [x] Skriv syntetiske tilfeller: allergiprøve vs. oppgitt allergi, legemiddel vs. vitamin, mat vs. trening, ukjent helsedetalj, eldre treningsopplegg og aktivitet uten sikkert tidspunkt. Tvetydige tilfeller skal kreve gjennomgang.
- [x] Kartlegg hele den faktiske profilen privat: dagens kategori, foreslått plassering, felter som bevares og uavklarte tilfeller. Gjennomgå også dagens Arkiv. Ikke utled diagnose fra prøver eller skap utført aktivitet av en plan.
- [x] Vis en lesbar endringsliste før apply; gjennomgå tvilstilfeller med brukeren. Ingen automatiske endringer bare basert på en collections gamle navn. Sikre at målene og allerede korrekt sorterte oppføringer beholdes.
- [x] Bruk samme revisjonskontrollerte tjeneste som manuell redigering. Behold originalt innhold/kilde og før en reverserbar flytteliste. Stopp ved endret eier/revisjon; ikke anvend bare deler av en godkjent atomisk endringsgruppe.
- [x] Kontroller at antall oppføringer og identiteter er bevart, at ny kjøring er idempotent og at ingen historiske snapshots eller kildedata er omskrevet. Private rapporter og eksempler skal ikke inn i Git.

## Oppgave 6: Ryddig helsevisning med legg til og rediger

**Filer:** `src/components/profile-records.tsx`, ny `src/components/health-record-editor.tsx`, `src/app/(app)/health/page.tsx`, eksisterende UI-primitiver. Ny `tests/health-profile.spec.ts`.

**Grensesnitt:** `HealthRecordEditor({record?, kind, subtype?, onSaved})` bruker oppgave 4 sine kontrakter/ruter. Redigering laster gjeldende revisjon. Eksisterende `ProfileView` beholdes bakoverkompatibel mens visningen grupperer underkategorier og gjennomgangsstatus.

- [x] Endre overskriften til «Helseprofil». Faner: Tilstander, Medisiner og tilskudd, Prøvesvar, Mål, Preferanser. Medisiner/Kosttilskudd og Matpreferanser/Treningspreferanser får hver sine seksjoner og relevante legg-til-handlinger.
- [x] Fjern importmerking og kildemerker fra hovedradene. Behold «Kilde og historikk» i detaljer med opprinnelse, originalopplysninger, usikre datoer/enheter og tidligere endringer. Ny eller rettet informasjon skal ikke miste opphav.
- [x] Gi hver oppføring en tydelig redigeringshandling og relevante skjemaer med eksplisitt lagring, avbryt og varsel om ulagret innhold. Vis forståelig konflikt med mulighet for å hente nyeste uten å miste eget utkast.
- [x] Fjern Arkiv-fanen først når alle oppføringer er enten korrekt plassert eller synlige i «Opplysninger til gjennomgang». En uklassifisert oppføring skal kunne beholdes og avklares uten feilaktig kategori. Ikke vis et tomt, permanent Arkiv som erstatning.
- [x] Behold daterte helsehendelser, med et tydelig skille fra profilopplysninger. Ikke utvid sykdomsanalyse eller send profilinnhold til KI automatisk.
- [x] Verifiser med syntetiske nettleserdata oppretting/redigering i alle fem faner, ukjente verdier, medisiner/tilskudd, preferanser, prøvesvar og tilgjengelig kildehistorikk. Test tom profil og en profil med uavklart historikk.

## Oppgave 7: Integrert kontroll og dokumentasjon

- [x] Oppdater produkt-/API-/datakontrakter med periodiske forslag, KI-utkast/atomisk lagring og redigerbar helseprofil. Dokumenter at informasjonen er grunnlag for senere analyse; ingen ny klinisk funksjon skal loves.
- [x] Kjør `pnpm lint`, `pnpm typecheck`, relevante enhets-/isolerte databasetester, relevante `pnpm test:e2e` og `pnpm build`. Bruk prosjektets eksisterende isolasjonskontroll; aldri utviklingsdatabasen til destruktive tester.
- [x] Kontroller I dag, historisk dato og Helse på desktop/mobil i lyst, mørkt og systemtema, tastatur og 200 % zoom. Begge perioder, sted i overskrift, avklaringer og skjemaer skal være lesbare uten horisontal overflyt.
- [x] Test uavhengig lagring, ulagrede utkast i den andre perioden, navigasjon, datobytte, forsinket KI, konflikt, kvittering og angre. Gjenta relevante sted-/tidssone-/værregresjoner, inkludert sommertid og historiske stedversjoner.
- [x] Kontroller sikkerheten for nye ruter og svar: eierskap/RLS, samme-eier-referanser, no-store, ingen sensitive logger eller nettleser-/offline-lagring. Bruk syntetiske fixturedata som ikke bygger på eierens opplysninger.
- [x] Gjør avgrenset review av begge delarbeider og integrert sluttgjennomgang. Registrer faktiske resultater, gjenværende blokkeringer og privat klassifiseringsstatus i ledgeren. Ikke meld private data ferdig sortert før gjennomgangen og kontrollert apply faktisk er utført.

## Ferdig når

Natt og dag har relevante forslag og én stedbadge i hver overskrift; KI og kortnotat har tydelig ulike roller uten tap av utkast. Helseprofilen kan legges til og redigeres i den nye inndelingen, med synlig avklaring av eventuelle uavklarte opplysninger. Arkiv-fanen og importpreget er borte uten at historikk eller data har forsvunnet. Kontrollene over er bestått og eventuelle eksterne/praktiske restpunkter er konkret dokumentert.

## Verifisert gjennomføring 24. oktober 2026

Implementert og kontrollert lokalt. pnpm lint, pnpm typecheck, pnpm test (262 tester i 47 filer, inkludert isolert LifeHint-testdatabase) og pnpm build bestod. Alle 55 registrerte nettlesertilfeller er verifisert: full kjøring ga 49 beståtte, deretter bestod alle seks rettede/isolerte tilfeller; siste fokuserte kjøring av 12 registrerings-/helse-/utkasttilfeller bestod. Den første konto-isolasjonstesten ble påvirket av samtidig global jobbscheduler-test; den bestod sekvensielt. Oppholdstestene følger nå dialogen bak stedbadgen. Lyst/mørkt/systemtema og mobil/desktop er kontrollert, samt faktisk 200 prosent Chrome-zoom med kontrollenes grenser innenfor skjermen. Ekte OpenAI-utkast → eksplisitt kontroll → atomisk lagring → kvittering → angre bestod med syntetisk testbruker.

Uavhengige gjennomganger fant og fikk rettet kildekonflikt/replay, konservativ klassifisering, manuelle slettinger, delvis capture-lagring, eksplisitt stedsforslag og JSONB-nøkkelrekkefølge. Nye regresjoner bestod etter observerte feil. Additive CLI-migreringer er lagt på isolert test og lokal utvikling uten nullstilling. Kun entydige eksisterende helseopplysninger er omplassert; tvilstilfellene beholdes helt uendret etter brukerens uttrykkelige valg. Private gjennomgangs- og bevisrapporter ligger ignorert i koordinatorledgerens katalog. Eksisterende arbeidsendringer er bevart; ingen commit, push eller skyendring.
