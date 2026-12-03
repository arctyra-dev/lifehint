# Neste forbedringspass: faktorvalg og tydelige helsekort

> **For agentic workers:** Bruk superpowers:executing-plans ved gjennomføring. Koordinatoren fører fremdrift; eventuell delegasjon følger AGENTS.md. Ingen Astra uten uttrykkelig tillatelse.

**Goal:** Gjøre det enkelt å registrere flere faktorer sammen og vise helseopplysninger og hendelser som lesbare, strukturerte kort.

**Architecture:** Gjenbruk journalens lagringskø og shadcn-dialog/drawer. Skill faktorutkastet i velgeren fra det lagrede skjemaet. Utvid helsekort med typede, redigerbare felt og hendelser med faktorer og tiltak; bevar eksisterende symptomer, originaldata og revisjoner.

**Tech Stack:** Eksisterende Next.js App Router, TypeScript strict, shadcn/Radix, Lucide, Supabase/Postgres, Vitest og Playwright.

**Spec:** Brukerens fem nettleserkommentarer 25. oktober 2026, denne planens produktvalg og docs/product-spec.md. Overordnet grunnlag: docs/superpowers/plans/2026-10-23-lifehint-local-first-draft.md.

Status: Implementert og kontrollert 25. oktober 2026. Privat ledger: `.local/factors-health-events/progress.md`. Bare gjennomgåtte symptomdefinisjoner og dokumenterte koblinger er anvendt; eldre doser/tiltak og øvrige tvilstilfeller er beholdt uendret.

## Produktvalg for dette passet

- Nye manuelle faktorvalg betyr «Ja». Velgeren tilbyr bare «Ja» og «Detaljer», samt «Fjern faktor». Ikke valgt betyr ikke registrert, aldri «Nei».
- Flere faktorer kan velges i samme dialog. Valgte rader blir stående med avkryssing og utvidbare detaljer rett under raden. Den sist valgte raden åpnes automatisk; brukeren kan åpne andre valgte rader igjen uten å miste innhold.
- «Lagre faktorer» bekrefter hele utvalget samlet. «Avbryt» forkaster bare dialogens utkast. Kryss, Escape og sveip ber om bekreftelse når utkastet er endret. På mobil brukes eksisterende drawer.
- Vurderinger, sted, sykdomssymptomer og korte notater beholder dagens automatiske lagring. Det skal fremgå at faktorendringene i dialogen venter på «Lagre faktorer».
- Eksisterende faktorbadges åpner samme velger med aktuell rad utvidet. Én redigeringsflyt erstatter dagens separate detaljpopover.
- Historiske «Nei», «Husker ikke», tall og detaljer bevares. Eldre nei/ukjent vises som tidligere registrert verdi og kan beholdes, endres eksplisitt til Ja/detaljer eller fjernes. Bare åpning og lagring uten endring skal ikke omskrive dem.
- «Kilde og historikk» og importmerker fjernes fra de ordinære helse- og hendelseskortene. Revisjoner, kildeidentitet, eksport og kontroll av kildekonflikter bevares internt. Uavklarte opplysninger forblir tydelig merket.
- Helsekort viser relevante egenskaper for sin type. Alvorlighetsgrad for en tilstand, symptomstyrke og legemiddeldose er forskjellige felt.
- Hendelser får tittel, type, datointervall, beskrivelse, symptombadges/faktorbadges og en egen liste «Dette gjorde jeg». Tiltak beskriver det brukeren oppgir å ha gjort, uten behandlingsråd eller vurdering av effekt.
- Et symptomnavn i gammel katalog er et valgbart begrep, ikke bevis på at symptomet inntraff under en bestemt hendelse. En historisk kobling til hendelse krever en eksplisitt og entydig kobling i materialet eller brukerens bekreftelse.

## Rammer

- Bevar alle pågående arbeidsendringer. Ingen opprydding i andre funksjoner, nye skyprosjekter eller publisering.
- Les relevante installerte Next.js-guider og søk shadcn-registry/dokumentasjon før implementering av endret UI.
- Private gjennomgangsrapporter og kildeutdrag blir i ignorert `.local/`. Offentlige tester bruker selvstendige syntetiske data.
- Ingen sensitive utkast i localStorage, offline-cache, CDN-cache eller logger.
- Manglende verdi er ukjent. Sluttdato uten verdi betyr ikke automatisk at et gammelt opphold eller en behandling fortsatt pågår.
- Ingen automatisk diagnose, dosekorreksjon, behandlingsendring eller konvertering av prøvesvar til tilstand.
- Migrering opprettes med installert Supabase CLI, uten nullstilling. Bare koordinatoren anvender den på utviklingsdatabasen. Testdatabase er isolert.
- Før faktisk fremdrift og verifikasjon i `.local/factors-health-events/progress.md` ved implementering. Denne planen er ikke en testkvittering.

## Gjennomgangsfokus

1. Faktorutkast må ikke overskrive notat, sted eller symptomer som endres eller lagres mens dialogen er åpen.
2. Historiske nei/ukjent og uavklarte kildedata må overleve uendret til brukeren tar et eksplisitt valg.
3. Likelydende symptomnavn må ikke produsere duplikater eller knyttes til feil hendelse/eier.
4. Et sent nettverkssvar, gjentatt lagreklikk eller revisjonskonflikt må ikke miste utkast eller doble hendelser.
5. Lange beskrivelser, tiltak og faktordetaljer må fungere på mobil, med tastatur og ved 200 % zoom.

## Oppgave 1: Faktorvelger med flere valg og samlet lagring

**Filer:** Endre `src/components/factor-picker.tsx`, `src/components/factor-picker.module.css`, `src/domain/factors.ts` og integrasjonen i `src/components/entry-form.tsx`. Utvid `tests/factors.test.ts`, `tests/registration-factor-place.spec.ts` og relevante autosave-tester.

**Grensesnitt:** Behold `FactorLog` og støtte for gamle verdier i kontrakten. Velgeren tar eksisterende faktorer, periode og en bekreftelsesfunksjon som bare leverer nye faktorer; journalen fletter dem inn i siste lokale registrering før eksisterende lagringskø brukes. Hendelsesmodus i oppgave 3 leverer sitt eget utvalg av relevante definisjoner og bruker samme velger.

- [x] Skriv og kjør tester som først feiler: velg tre faktorer, fyll detaljer på to, søk videre, fjern én og lagre; ingen endring sendes før bekreftelse.
- [x] Bygg et minnebasert utkast ved åpning. Søk skjuler ikke valgte faktorer eller deres detaljer. Hindre duplikater på stabil kode og normalisert navn. Egendefinerte faktorer beholder samme kode gjennom redigering.
- [x] Bruk tilgjengelige knapper med `aria-expanded` for detaljer og «Ja»/«Detaljer» som valg. Behold eksisterende periodetilpassede forslag og eksplisitt søk på tvers.
- [x] Bekreft én samlet faktorendring gjennom journalens kø. Ikke opprett revisjon for et uendret utkast. Vis Lagrer/Lagret/feil og behold gjenforsøk/angre. Ved feil beholdes utkastet; ved konflikt stoppes overskriving til gjennomgang.
- [x] Kontroller egne faktorutkast ved navigasjon. Ved samtidige faktorendringer mens dialogen er åpen skal brukeren gjennomgå forskjellen, mens endringer i andre felt bevares.
- [x] Test avbryt, Escape, drawer-sveip, tomme detaljer, gamle nei/ukjent, forsinket lagring, dobbeltklikk og uendret lagring. Kontroller badges og fokus etter lukking.

## Oppgave 2: Helsekort med relevante og redigerbare egenskaper

**Filer:** Endre `src/components/profile-records.tsx`, `src/components/health-profile.module.css`, `src/components/health-record-editor.tsx`, `src/contracts/index.ts`, `src/domain/health-records.ts` og `src/server/health-records.ts`. Opprett en liten `src/domain/health-record-facts.ts` for den eksplisitte feltkartleggingen. Utvid helseprofilens enhets-, database- og nettlesertester.

**Grensesnitt:** Nye nullable felt i `ClinicalRecordDetails`: `severity`, `startedOn`, `stoppedOn`; viderefør eksisterende `frequency`, dose, enhet og inntakstid. Valider faktiske datoer og rekkefølgen mellom dem. Ikke bruk importtid eller «kjent fra» som startdato. Uavklart legacy-verdi skal kunne vises som uavklart uten å bli tolket som en bekreftet dato.

- [x] Skriv og kjør tester som først feiler for typetilpassede fakta, datoer, uavklart alvorlighetsgrad, nullverdier og manuell rettelse som har forrang over gammel kilde.
- [x] Vis kompakt topp med tittel/rediger, deretter relevant faktarute og beskrivelse. Tilstander viser alvorlighetsgrad og kjente start-/sluttdatoer; medisiner/tilskudd viser dose, enhet, hyppighet, inntakstid og kjente start-/sluttdatoer. Andre typer beholder egne resultater, måltyper eller preferansevalg.
- [x] Gi feltene norske etiketter, og unngå lange rekker tomme egenskaper. Behold nødvendig informasjon om usikkerhet, særlig ukjent enhet og uavklart plassering.
- [x] Gjør nye felt redigerbare med eksisterende revisjons- og konfliktkontroll. Utelatt felt bevarer gammel verdi; eksplisitt null fjerner bare det aktuelle feltet.
- [x] Fjern `SourceHistory` fra ordinære kort og oppdater innledningsteksten. Behold sammenligning ved kildekonflikt i redigeringen og historikk i backend/eksport.
- [x] Kartlegg bare dokumenterte, entydige legacy-felt. Ingen generell heuristikk over all fritekst; manuelt rettede opplysninger får ikke tilbake gamle verdier. Personlige tvilstilfeller rapporteres privat til gjennomgang før eventuell endring.
- [x] Verifiser eierskap, uendret lagring, gamle originalverdier og historiske revisjoner i databasetester.

## Oppgave 3: Hendelser med symptomer, faktorer og tiltak

**Filer:** Skill `EventSettings` ut fra `src/components/profile-records.tsx` til `src/components/health-events.tsx`. Opprett `src/components/health-event-card.tsx` og `src/domain/health-events.ts`. Endre `src/app/(app)/health/page.tsx`, `src/contracts/index.ts`, `src/server/api.ts`, `src/server/event-jobs.ts` og `src/server/repository.ts`. Opprett CLI-migrering for nødvendige nye eventfelt og revisjonskontroll. Utvid `tests/server-event-jobs.test.ts` og opprett målrettede hendelses-/database-/nettlesertester.

**Grensesnitt:** Behold `HealthEvent.symptoms`/`SymptomLog` for symptomer og valgfri styrke. Legg til `factors: FactorLog[]`, `actions: { id: string; title: string; details: string }[]` og `revision`. Behold `notes` som beskrivelse. Gi `POST /events` de nye valgfrie feltene med tomme standardverdier og legg til eierbeskyttet `PATCH /events/:id` med `expectedRevision`. Bruk samme forespørselsidentitet ved gjenforsøk etter uavklart POST-utfall.

- [x] Skriv og kjør tester som først feiler for opprett/rediger med symptomer, faktorer og tiltak, ugyldige datoer, annen eier, gammel revisjon og gjentatt POST.
- [x] Vis «+ Symptom», «+ Faktor» og «+ Tiltak» i hendelsesredigeringen. Symptomene har valgfri styrke; faktorer har Ja/detaljer. Hendelsesforslag skal ikke arve nattens standardliste. Katalogvalg oppretter ikke automatisk dag-/nattregistreringer.
- [x] Vis hendelseslisten som egne kort med typebadge, tittel, datointervall inklusive år, beskrivelse, badges og liste over tiltak. Vis sluttstatus uten å anta «pågående» for historisk ukjent sluttdato. Redigering skjer i dialog/drawer; ny hendelse åpnes fra «Legg til hendelse».
- [x] Bevar oppgitte tiltaksdetaljer, inkludert dose/enhet/hyppighet, som brukeropplysninger. Ikke fyll inn anbefalinger eller koble dem automatisk til brukerens faste medisiner.
- [x] Invalider berørte beregninger ved opprettelse og redigering, inkludert både gammelt og nytt datointervall. Bevar gamle snapshots og kjente tidspunkt. Kontroller eksport og øvrige hendelsesvisninger mot utvidet kontrakt.
- [x] Sikre transaksjon, revisjon, kilderevisjon og eier/RLS for eventuelle nye tabeller/referanser. Verifiser gjenforsøk, konflikt og bevarte utkast ende til ende.

## Oppgave 4: Kontrollert opprydding i eldre opplysninger

**Filer:** Utvid eksisterende `scripts/reconcile-health-profile.ts` og tilhørende server-/domenehjelpere bare der det trengs. Rapporter og gjennomgåtte mappinger ligger i `.local/factors-health-events/`, aldri i repoets offentlige dokumentasjon.

- [x] Lag en privat forhåndsvisning med original, foreslått norsk navn, kategori, eventuelle eksplisitte hendelseskoblinger og begrunnelse. Skill symptomdefinisjon fra datert observasjon og fra løs koblingsrad.
- [x] Gjenbruk entydige symptomdefinisjoner som valgbare begreper uten å skape forekomster. Vis konkret omplassering før anvendelse; tvetydige rader og koblinger blir stående til brukeren har gjennomgått dem.
- [x] For eldre hendelsesnotater: foreslå beskrivelse, tiltak og observasjoner hver for seg. Bevar hele originalteksten. Doser, datoer, uklare enheter og usikre koblinger må gjennomgås før strukturert lagring.
- [x] Anvend bare gjennomgåtte mappinger atomisk med kontroll av kildeidentitet og gjeldende revisjon. Ingen sletting av originalrader eller historikk og ingen dupliserte forekomster ved gjentatt kjøring.
- [x] Bruk syntetiske tester til å bevise at katalog uten dato ikke blir en sykdomshendelse, og at endret kilde stopper en tidligere godkjent mapping.

## Oppgave 5: Integrert kontroll og dokumentasjon

- [x] Oppdater `docs/product-spec.md`, `docs/api-contract.md` og `docs/db-contract.md` til de faktiske kontraktene. Dokumenter at samlet faktorlagring erstatter tidligere øyeblikkelig lagring inne i faktorvelgeren.
- [x] Kjør `pnpm lint`, `pnpm typecheck`, relevante enhets- og databasetester, relevante `pnpm test:e2e`-tester og `pnpm build`. Bruk bare isolert LifeHint-testdatabase til databasekontroll; følg eksisterende testoppsett.
- [x] Kontroller ekte rendring på desktop og mobil i lyst, mørkt og systemtema, tastatur, fokus, skjermlesernavn, 200 % zoom og lange badge-/tiltakstekster.
- [x] Gjennomfør registrering → flere faktorer/detaljer → lagring → oppdatering → angre, med parallelle notatendringer. Gjennomfør hendelse → symptomer/faktorer/tiltak → lagring → redigering → konflikt → eksport.
- [x] Kontroller autentisering, annen eier, ingen utilsiktet logging/cache og at eldre data fortsatt er lesbare. Før resultater og eventuell utestående privat gjennomgang i ledgeren.

## Ferdig når

- Flere faktorer kan velges og utdypes uten at menyen lukkes, og ett lagreklikk bekrefter utvalget uten tap av andre endringer.
- Nye manuelle faktorvalg har Ja/detaljer; historiske verdier er bevart.
- Helsekort viser relevante fakta uten «Kilde og historikk» eller importmerking, samtidig som originaler og konfliktsikring er intakt.
- Hendelser har lesbare kort, redigering, symptomer, faktorer og tiltak.
- Ingen tvetydig personlig opplysning er flyttet uten gjennomgang med brukeren.
- Påkrevd teknisk og visuell kontroll er dokumentert. Planen alene innebærer ingen implementering eller bestått akseptanse.


## Faktisk kontroll

- 321/321 enhets- og databasetester på isolert LifeHint-testdatabase; 35/35 integrerte nettlesercaser, én ekstra faktor-/revisjonskonflikt og én ekte OTP/API/DB/eksport-flyt består.
- Desktop/mobil, lyst/mørkt/system, tastatur, drawer og faktisk 200 % Chrome-zoom kontrollert. Ved zoom: CSS-bredde og scrollbredde 720, ingen overløpselementer eller JavaScript-feil.
- Lint, typecheck og produksjonsbygg består. To CLI-opprettede migreringer er anvendt på isolert testdatabase og LifeHint-utviklingsdatabase uten nullstilling.
- Sluttgjennomgangens tre funn er rettet med regresjoner: nye kildeendringer kommer tilbake til gjennomgang, import kan ikke overskrive manuelle hendelsesrettelser, og uendrede ugyldige historiske datoer hindrer ikke en uavhengig notatendring.
- Privat etterkontroll bekrefter at originalrader, beskrivelser og tiltak er uendret, og at bare godkjente katalogdefinisjoner og dokumenterte koblinger er anvendt. Ingen historisk styrke er konvertert til 1–5.
