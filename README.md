# LifeHint

Privat norsk helsejournal som knytter søvn og aktivitet til energi, hverdagsfaktorer, steder og vær. Første utkast utvikles lokalt med Next.js, TypeScript, Tailwind, shadcn/ui og Supabase. Ingen n8n.

## Lokal oppstart

Krever Node.js 22.13 eller nyere, pnpm 11.25 og Docker. Bruk prosjektets låste avhengigheter:

```powershell
pnpm install --frozen-lockfile
pnpm local:setup
pnpm demo:seed
pnpm build
pnpm start
```

LifeHint bruker app-port **3008**, Supabase API **55321**, Postgres **55322**, Studio **55323** og lokal innboks **55324**. Backend bindes til loopback. Voysa og eksisterende Supabase-prosjekter skal ikke endres. `local:setup` starter eget prosjekt og legger til manglende migrasjoner; det nullstiller ikke databasen. Lokale nøkler lagres privat i `.env.local`.

Bruk `local:setup` for oppstart. Hjelperen setter eksplisitte localhost-bindinger og kontrollerer Docker-portene før den melder klar; Docker Desktop kan ignorere nettverkets standardbinding. Den endrer ingen globale Docker-innstillinger. Hvis en eldre LifeHint-instans bruker andre bindinger, stopp bare LifeHint med `local:stop` og kjør oppsettet på nytt. Data bevares.

`pnpm start` starter det ferdige bygget og køarbeideren lokalt på HTTPS. Bruk dette når du tester appen. Kjør `pnpm build` på nytt etter kodeendringer. `pnpm dev` starter utviklingsmodus med Webpack og oppdaterer seg ved filendringer. Første besøk på en rute i utviklingsmodus kan ta tid mens Next.js kompilerer den.

Køarbeideren må kjøre for synkronisering, teksttolking og beregninger. Den leser Supabase Queues og lagrer kildedata, normaliserte målinger og versjonerte analyser i lokal database. Nettleseren kaller LifeHint, og leser ikke direkte fra Garmin.

Ved separat feilsøking starter `pnpm dev:web` bare web med det samme lokale sertifikatet, og `pnpm dev:worker` bare køarbeideren.

Appen åpnes på `https://localhost:3008`. Oppstart lager et selvsignert sertifikat i ignorert `certificates/` med OpenSSL (på Windows brukes Git-installasjonens OpenSSL hvis tilgjengelig). Ingen rotsertifikater installeres og maskinens tillitslager endres ikke. Nettleseren kan kreve at du selv godtar det lokale sertifikatet første gang. Automatiske nettlesertester bruker HTTP på localhost i sitt separate testmiljø.

`demo@lifehint.test` og `other@lifehint.test` er uavhengige syntetiske testkontoer. Be om e-postkode i appen og åpne [lokal innboks](http://127.0.0.1:55324). Ingen e-post sendes eksternt. Demokontoer er avskåret fra eksterne helsetjenester og OpenAI. Privat eierkonto forhåndsopprettes med importverktøyet; eieradressen konfigureres kun privat i `LIFEHINT_OWNER_EMAIL`.

For å stoppe appen, avslutt `pnpm start` eller `pnpm dev`. Bruk `pnpm local:stop` hvis du også vil stoppe LifeHints lokale backend med data i behold. Ikke bruk `supabase stop --all`, `db reset` eller delte innloggingskommandoer.

## Privat publisering

Se [oppsett for privat publisering](docs/private-publishing.md) for Vercel, Supabase Auth og Resend.

## Verifikasjon

```powershell
pnpm exec playwright install chromium
pnpm verify
```

Verifikasjon bruker egen app **3018**, API **55331**, database **55332** og innboks **55334**. Utviklingsdata nullstilles aldri. Databasetester nekter alle andre adresser. En eksisterende Chromium kan velges med `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`. Enkeltkontroller finnes som `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:e2e` og `pnpm build`; databasetestene krever eksplisitt `LIFEHINT_TEST_DATABASE_URL` fra testmiljøet.

Automatiserte tester beviser ikke faktisk tilgang til Garmin, OpenAI eller Frost. Reelle integrasjonstester og begge private importavstemmingene er også gjennomført; rapportene oppbevares i ignorerte lokale filer.

## Tilkoblinger og private data

- Garmin Personal-nøkkel legges inn under **Innstillinger** etter fersk innlogging. Den lagres i Supabase Vault, aldri i nettleserlagring. Tilgjengelige målinger avhenger av Personal-APIet. Livsstilsloggføring støttes ikke uten et dokumentert endepunkt. Frakobling ugyldiggjør aktive jobber.
- OpenAI-nøkkel opprettes gjennom den sikre Platform-flyten og lagres server-side i ignorert `.env.local`. KI krever samtykke. Førsteutgaven bruker skjema og valgfri teksttolking; taleopptak er satt på vent. Tekst kan lagres automatisk når det er slått på, med kvittering og angre. Medisinske og tvetydige opplysninger krever gjennomgang.
- MET gir værvarsel. Historiske observasjoner krever `FROST_CLIENT_ID`, stasjonsdekning og et eksplisitt bekreftet sted/tidsrom. Prognose og målt vær vises separat. Nåværende koordinater antas aldri å gjelde historiske datoer.
- Lufttrykk vises i hPa, redusert til havnivå, når værkilden har det. Stasjonstrykk og QNH blandes ikke inn. Månefase og belyst prosent beregnes lokalt med Astronomy Engine for kl. 12 i stedets tidssone på den valgte datoen, ellers profilens tidssone. Måneopplysningene er beregnet kontekst og krever ingen ekstra API-nøkkel.
- Månedlig intern OpenAI-grense er USD 10 med samtidighetssikre reservasjoner. Leverandørens egen fakturering og datalagringsvilkår gjelder i tillegg. `store:false` er ikke en garanti om null oppbevaring hos leverandøren.

Det offentlige repoet skal aldri inneholde reelle helsedata, stedkoordinater, lyd, nøkler eller private eksportfiler. `.local/`, `.env*` og sertifikater er ignorert. PWAen cacher bare statiske ikoner; den tilbyr ikke frakoblet journalføring. Bare temavalg lagres som nettleserpreferanse.

Under **Innstillinger → LifeHint som app** finnes installasjon når nettleseren tilbyr det, eller instruksjoner for nettlesermenyen og Safari på iPhone/iPad. Oppdateringer kan kontrolleres og aktiveres der uten sideinnlasting. Lagre journal og utkast før du deretter velger å laste siden på nytt; da vises en egen advarsel om ulagrede endringer. Appen laster aldri siden på nytt automatisk ved en oppdatering.

## Beregninger og etterregistrering

Analyser beregnes i backend og lagres med kildegrunnlag, tidspunkt, algoritmeversjon og tidssone. Median og variasjon bruker de foregående 42 dagene med minst 21 sammenlignbare målinger. Faktor- og værgrupper krever også minst 7 dager i hver gruppe. Manglende svar blir aldri til «nei», og værvarsel brukes ikke som målt historisk vær. Dagsfaktorer kan sammenlignes med samme dags energi og den påfølgende nattens søvn; nattvær knyttes til riktig natt-til-dato. Sammenhenger beskrives uten sykdomsprediksjon.

Etterregistrering og kildeendringer kølegger berørte beregninger på nytt. Gamle versjoner beholder opplysningene som var kjent da de ble laget. Bekreftede opphold oppdaterer stedskonteksten også uten værdekning. Hvert opphold kan omfatte opptil 366 lokale datoer; manuell værsynkronisering kølegger nåværende dato og opptil 365 historiske datoer per kjøring. Lengre opphold deles opp, og resterende værhull kan hentes ved ny synkronisering.

## Historisk import

Private kildefiler plasseres i ignorert `.local/imports/`. Importverktøyet forventer `sleep-2026.xlsx` og `prototype-export.json`; kildeidentitet og komplette rådata bevares. Undersøk alltid tørrkjøring før lagring:

```powershell
node --conditions=react-server --import tsx scripts/import-private.ts --dry-run
node --conditions=react-server --import tsx scripts/import-private.ts --apply --repeat-check
```

Detaljerte rapporter lagres privat i samme mappe. Importen retter det eksplisitt avklarte arkåret til 2026, skiller dagsdato fra natt-til, og tolker `8.51` som 8 timer og 51 minutter. Regnearkets tidsbrøker behandles separat. Ukjent periode for gjennomsnittlig HRV, manglende datoer og uløste celler beholdes uten å bli gjetninger i analysene. En ny kjøring skal ikke duplisere observasjoner eller overskrive manuelle registreringer.

## Innlogging og gjenoppretting

Nye offentlige kontoer er sperret. Eksisterende brukere logger inn med e-postkode; valgfri autentiseringsapp håndheves både i API og database. Eksport, Garmin-nøkkel og kontosletting krever nylig bekreftet identitet.

Ved mistet autentiseringsapp kan maskinens lokale administrator kjøre følgende med sin konfigurerte eieradresse:

```powershell
node --conditions=react-server --import tsx scripts/recover-local-owner.ts --confirm-owner=<eieradresse>
```

Dette er begrenset til LifeHints lokale utviklingsdatabase. Det fjerner bekreftede faktorer, tilbakekaller økter og ugyldiggjør jobber, slik at eieren må logge inn igjen. Bruk det kun ved faktisk gjenoppretting.

Produktkrav og utviklingsplan ligger i [docs/product-spec.md](docs/product-spec.md) og [utviklingsplanen](docs/superpowers/plans/2026-10-23-lifehint-local-first-draft.md). Første lokale utkast er verifisert med reell Garmin-import og gjentatt synkronisering, Frost-lagring og dagsvisning, OpenAI-teksttolking og begge historiske importer. Tale er utsatt; publisering og domenekjøp inngår ikke.


## Daglig bruk

Hovedmenyen har I dag, Dagbok, Innsikt, Trening og Helse. Registrer er tilgjengelig fra alle skjermene. Dagbok samler dag og natt etter dato; Utvikling viser valgte målinger. Innstillinger samler profil, steder, tilkoblinger, tema, installasjon og datakontroll. Den tidligere adressen `/me` videresender til `/settings`.

Innsikt henter bare gjeldende sammendrag med 20 per side (maksimalt 50). Grunnlag og tidligere vurderinger lastes ved åpning. Vanlige lesekall har 30 sekunders tidsavbrudd og kan prøves igjen; lagring gjentas ikke automatisk.

Vær oppsummeres per lokalt døgn og bekreftet sted/opphold, med målt vær skilt fra varselet for resten av dagen. Nedbør summeres bare for komplette intervaller. Delvis dekning og manglende målinger vises som det. Eldre punktmålinger beholder sin opprinnelige betydning.
## Gjennomgått sortering av eldre treningsopplegg

`scripts/reconcile-training.ts` lager et privat forslag fra en eksplisitt Supabase CLI-lest kildesnapshot. Kjør med `node --conditions=react-server --import tsx scripts/reconcile-training.ts --remote .local/training-reconciliation/remote-training.json`. Standard er dry-run. Kontroller gruppering, rekkefølge og hele kildegrunnlaget før planens `reviewed` settes til `true`; bruk deretter `--plan <privat-plan> --apply`. Kildeprosjektet leses med eksplisitt CLI-prosjektreferanse, uten å koble repoet til det eller skrive til skyen.

Bare entydige, uendrede øvelsesgrupper blir låste maler under Trening → Økter. Originalene beholdes, og uavklart innhold forblir til gjennomgang. Kildemapping lager ingen Garmin-koblinger eller gjennomføringer. Gjenkjøring av samme plan lager ikke duplikater. Planer, kildeinnhold og rapporter må ligge i ignorert `.local`.

## Felles øvelsesregister

Trening har Økter og Øvelser. Velg søkbare øvelser til en ny økt; personlige sett, repetisjoner og notater holdes på økten. Manglende generelle øvelser kan opprettes med eksplisitt samtykke til deling med alle brukere. Eldre låste opplegg og aktivitetskoblinger endres ikke. `/health/training` videresender til `/training`.

Exercise data by [RepDB (repdb.co)](https://repdb.co/). RepDBs gratisbibliotek brukes inne i appen med kreditering under [Free Tier License v1.0](https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md). Leverandørens JSON/bilder skal ikke legges i dette offentlige repoet eller viderepubliseres som eget datasett/API. Hent offentlig JSON fra `https://exercise-dataset.com/exercises.json` til ignorert `.local/`, og kjør `pnpm exec tsx scripts/import-exercises.ts .local/exercises.json` for validering uten skriver. Kontroller kilde/lisens, bruk `--retrieved-at <ISO-tidspunkt>` for hentetid og `--apply` for atomisk lokal import. Kildesnapshot, metadata og lisens bevares privat. Navnekollisjoner beholdes til gjennomgang uten overskriving.

RepDB-tekst er på engelsk, mens appgrensesnittet er norsk; vanlige øvelser har norske søkealiaser. Kildeklassifiseringer støtter søk og senere beskrivende analyser, men MET-/sikkerhetstagger utleder ikke kalorier, medisinsk egnethet eller måloppnåelse.

## Stedssøk

Stedssøk bruker [Photon](https://github.com/komoot/photon) med OpenStreetMap-data, uten konto eller API-nøkkel. Valgte koordinater og kildeidentitet lagres i databasen; tidligere Mapbox-steder og historiske stedversjoner beholdes. Søk dekker adresser og geografiske stedsnavn. Tidssonen beregnes lokalt med `geo-tz/all`. Den offentlige Photon-serveren tillater moderat bruk, men gir ingen oppetidsgaranti; løsningen er beregnet på dagens private bruk. Søkeord sendes fra serveren til Photon og mellomlagres ikke. Ingen søk bruker Mapbox Geocoding eller faller tilbake til Permanent.

Kartforhåndsvisning bruker fortsatt den separate Mapbox Static Images-tjenesten. Den kan konfigureres med `MAPBOX_ACCESS_TOKEN` i den ignorerte `.env.local`; nøkkelen brukes bare på serveren, aldri i en `NEXT_PUBLIC_`-variabel. Kart er valgfritt: stedssøk og lagring virker uten nøkkelen. Mapbox-kartbruk har egne priser og kvoter, uavhengig av geokoding.
