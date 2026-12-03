# LifeHint: frontend, brukervennlighet og stabilitet

## Utgangspunkt og mål

LifeHint skal oppleves som en personlig helsedagbok: først forstå dagen, deretter registrere og utforske sammenhenger. Planen bruker frontend-design, ux-writing, copy-editing og animate.

Undersøkelsen avdekket to problemer som må løses først:

- **Omlastingsløkken:** Turbopack i installert Next.js sender gjentatte restart-signaler. Det eksisterende produksjonsbygget lastet uten denne løkken.
- **Innsikt:** Endepunktet henter alle versjoner for 90 dager, omtrent 1,3 GB lagrede snapshots. Forespørselen fikk den separate forhåndsvisningen til å gå tom for minne.

Planen er implementert og verifisert 24. oktober 2026. Beskrivelsen over dokumenterer utgangspunktet før gjennomføringen; Webpack brukes nå lokalt på HTTPS-port 3008.

Skjermbilder fra gjennomgangen er lagret privat.

## 1. Stabiliser lokal bruk og datahenting

- [x] Bruk Nexts dokumenterte `--webpack`-valg for lokal utvikling, med eksisterende HTTPS og port 3008. Behold worker og backend-oppsett. Verifiser stabil lasting, navigasjon og én vanlig kodeoppdatering uten omlastingsløkke.
- [x] Endre innsiktslisten til gjeldende versjoner, korte sammendrag og markørbasert sideinndeling: 20 elementer per side, maksimalt 50. Hent detaljer og tidligere versjoner først når brukeren åpner dem.
- [x] La dashboardet hente én aktuell vurdering direkte fra databasen. Unngå å hente alle dagsversjoner og filtrere i JavaScript.
- [x] Legg til `InsightListItem`, `nextCursor` og et eierbeskyttet detaljendepunkt. Behold historiske snapshots og eksisterende detaljtypen `Insight`.
- [x] Innfør 30 sekunders tidsavbrudd for vanlige lesekall, med en forståelig feil og «Prøv igjen». Ingen automatisk gjentakelse av lagring.
- [x] Kontroller indeksbehov og at uendrede inngangsdata ikke oppretter nye innsiktsversjoner. Ingen sletting av historikk inngår.

**Godkjent når:** normal navigasjon er stabil, innsiktslisten returnerer under 256 KB, og gjentatt åpning ikke gir minnevekst eller ubegrensede forespørsler.

## 2. Ny struktur og visuelt uttrykk

Godkjent hovedmeny blir **I dag · Dagbok · Innsikt · Helse**, med separat inngang til **Innstillinger** og en gjennomgående **Registrer**-handling.

| Område | Innhold og prioritering |
|---|---|
| **I dag** | Kort dagsstatus, egen registrering, søvn, aktivitet og omgivelser. Tilkoblingsproblemer vises bare når de påvirker innholdet. |
| **Dagbok** | Datoer først, med dag og natt samlet. Valgt dato åpner en egen dagsvisning. Grafer blir en separat «Utvikling»-visning med valgbare målinger. |
| **Innsikt** | Nyeste gjeldende observasjoner og mulige sammenhenger. Grunnlag og versjonshistorikk åpnes ved behov. |
| **Helse** | Sykdom, skader, hendelser og eksisterende helsehistorikk, medisiner, prøver og mål. Importerte opplysninger beholder dagens lesetilgang. |
| **Innstillinger** | Profil, steder og opphold, Garmin, KI, utseende, appinstallasjon, sikkerhet og datakontroll. |

`/history` beholdes som adresse for Dagbok. Nye adresser blir `/health` og `/settings`; `/me` videresendes til innstillinger. Oppdater interne lenker og bevar relevante datoparametere.

**Designstandard:**

- Én tydelig datokomposisjon og sammenhengende dagsfortelling. Bruk seksjoner og luft; reserver kort for innhold som faktisk hører sammen.
- Selvhostet **Atkinson Hyperlegible Next**, venstrejustert tekst, 16 px brødtekst og maksimalt omtrent 75 tegn per tekstlinje.
- Grunnpalett: papir `#F7F8FC`, blekk `#172238`, iris `#4E57A8`, natt `#151C2C`, lys tekst `#E6EAF5`, lys iris `#B8C2FF`. Systemtema forblir standard.
- shadcn undersøkes før nye komponenter opprettes. Lucide beholdes.

Dagens grunnstruktur:

```text
Dato                                      Registrer
Kort status med lenke til grunnlaget
Din registrering / registrer hvordan dagen var
Natten til i dag          Aktivitet
Vær og omgivelser
```

## 3. Registrering, responsivitet og språk

- [x] Samle dato og dag/natt-valg ett sted. Behold «I dag», «I går» og datovelger for etterregistrering.
- [x] Prioriter energi/opplevd søvn, notat og lagring. Faktorer, symptomer og sted blir valgfrie utvidelser. «Skriv med egne ord» blir en sekundær inngang til samme registreringsflyt.
- [x] Vis relevante Garmin-målinger som støtte. Behold utkast, konfliktvarsling, kvittering, angremulighet og skillet mellom ubesvart og «Nei».
- [x] Flytt hendelser til Helse og gi seksjonen hele innholdsbredden. Skjemaet får én kolonne ved smal plass; datofeltene kan stå sammen når begge får tilstrekkelig bredde.
- [x] Bruk bunnmeny under 1024 px og sidemeny fra 1024 px. Skjemaoppsett styres av tilgjengelig innholdsbredde; unngå to konkurrerende skjemapaneler på nettbrett.
- [x] Rett enheter og rå etiketter: søvn i timer/minutter, vekt i kg og norsk visning av datakvalitet. Bevar faglige forskjeller mellom målinger.
- [x] Fjern gjentatt veiledning, jobboversikter, versjonsnummer og tekniske kvalitetsstrenger fra vanlig dagsvisning. Behold nødvendige forklaringer om samtykke, manglende data og konsekvenser av handlinger.

Eksempler: «Se grunnlaget · 100 % dekning» blir **«Se grunnlaget»**. Feilmeldinger beskriver problemet og neste handling uten en ekstra generell feiltittel.

Bevegelse begrenses til tilbakemelding og åpning/lukking: 150 ms for små popoverflater, 200 ms for dialoger og paneler. Fjern `transition-all` og dagens 500 ms panelåpning. Tastaturnavigasjon er umiddelbar; redusert bevegelse respekteres. Ingen ny animasjonsavhengighet.

## 4. Vær som faktisk dagsoppsummering

- [x] Legg til en versjonert `WeatherDailySummary` i eksisterende værsnapshot. Behold eldre punktmålinger og deres betydning for historiske analyser.
- [x] Beregn perioden mellom to lokale midnatter, inkludert døgn på 23 og 25 timer. Vis separate oppsummeringer ved forskjellige steder/opphold.
- [x] Vis temperaturspenn, nedbør, høyeste registrerte middelvind, gjennomsnittlig lufttrykk og skydekke når grunnlaget finnes. Manglende data forblir manglende.
- [x] Behandle Frosts timesnedbør som timen **før** referansetidspunktet og METs `next_1_hours` som timen **etter**. Summer bare komplette intervaller uten overlapp.
- [x] Skill «Målt så langt» fra «Varslet resten av dagen». Historiske dager presenteres med observerte data.
- [x] Vis månefase og belyst prosent kompakt. Behold en diskret kildelenke til MET og lisensinformasjon; hentetid, dekningstall og tekniske tidsvinduer lagres fortsatt for etterprøvbarhet.

## 5. Gjennomføring og kontroll

Én koordinator eier planen, felles kontrakter og integrasjon og er brukerens kontakt. Avgrensede agentoppgaver kan dekke datahenting/vær, frontend og tekstgjennomgang. Ingen agenter bruker Astra.

Rekkefølge: **stabilitet → kontrakter og datahenting → navigasjon/design → sider og registrering → integrert kontroll**.

Kontrollen skal dekke:

- Gjeldende/erstattede innsikter, sideinndeling, eierskap, avgrenset responsstørrelse og stor syntetisk historikk.
- Værintervaller, sommertid, delvis dekning, flere steder, manglende trykk og gjentatt henting.
- Etterregistrering, dag/natt, utkast, konflikt, angre og KI-samtykke.
- Bredder 360, 390, 768, 834, 1024 og 1440 px; lyst, mørkt og systemtema; tastatur, 200 % zoom og redusert bevegelse.
- Ingen horisontal scrolling eller avkuttede skjemaer. Hendelsesseksjonen bruker hele innholdsbredden.
- `pnpm lint`, `pnpm typecheck`, relevante tester og `pnpm build`, etterfulgt av nye skjermbilder og samlet visuell gjennomgang.

Next.js, TypeScript, Tailwind, shadcn og eksisterende auth videreføres. Tale forblir utsatt. Denne runden innfører ingen sykdomsprediksjoner eller nye medisinske redigeringsfunksjoner.


## Verifisert gjennomføring, 24. oktober 2026

- `pnpm lint`, `pnpm typecheck` og `pnpm build` bestod på den endelige implementasjonen. Produksjonsbygget ble lagt i en separat ignorert lokal mappe for å bevare den aktive utviklingsserveren.
- Hele enhets- og databasepakken bestod med 204 tester i den isolerte LifeHint-testdatabasen. De additive leseindeksene ble opprettet med installert Supabase CLI og anvendt uten å nullstille data.
- Alle 36 registrerte nettlesertester ble verifisert gjennom full kjøring på 35 tester, den nye innsiktstesten og målrettede sluttkjøringer etter de siste endringene. Reell isolert OTP/TOTP, konto- og eierbeskyttelse, kvittering/angre, utkast/konflikt, samtykke og PWA ble beholdt og kontrollert.
- Skjermbilder med uavhengige syntetiske data dekker 360, 390, 768, 834, 1024 og 1440 px i lyst og mørkt systemtema. Eksplisitt lyst/mørkt tema og systembytte bestod. Hendelsesskjemaet bruker full bredde. Tastatur, fokusretur og redusert bevegelse bestod.
- Ekte Chromium-nettleserzoom på 200 % ble kontrollert i en separat testprofil på I dag, Helse og Registrer, uten horisontal scrolling eller kjørefeil.
- Faktisk HTTPS på port 3008 bestod en kildekodeoppdatering og tilbakeføring med bevart syntetisk utkast og null dokumentomlastinger. Navigasjon gjennom fem skjermer ga ingen kjørefeil eller omlastingsløkke.
- Innsiktslisten og dashboardet har avgrenset SQL-projeksjon. Store syntetiske beregningsgrunnlag beholdes i databasen; liste og dashboard ble verifisert under 256 KB. Detaljer og versjoner lastes ved åpning. Tolv åpne/lukke-runder ga under 5 MB minnevekst etter garbage collection og avgrensede forespørsler.
- Værdekning, sommertid, delvise intervaller, flere steder, manglende trykk, historiske prognoser, kildefiltre og gjentatt henting bestod. Live MET og Frost ble kontrollert med offentlige Oslo-koordinater som er uavhengige av eierens steder. Tidligere verifisert Garmin, OpenAI og begge private importer er bevart fra lokalplanens akseptanse.
- Uavhengig integrert gjennomgang fant to feil i blandede væroppsummeringer. Begge ble rettet med regresjonstester. Senere sluttkontroll rettet også tomme værperioder, unødvendig overføring av beregningsgrunnlag og doble dag/natt-parametere.

Detaljert koordinatorledger og skjermbilder ligger i ignorerte lokale mapper. Ingen private data, nøkler eller rapporter inngår i kildekoden. Ingen gjenstående planpunkter.
