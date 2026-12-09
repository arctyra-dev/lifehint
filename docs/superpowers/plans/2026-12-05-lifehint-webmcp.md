# LifeHint WebMCP og delegert agenttilgang

## Beslutning 9. desember 2026

WebMCP er automatisk tilgjengelig i den innloggede lokale appen med en kompatibel nettleser. Dagbok, Trening og Helse bruker samme øktbundne fullmakt, inkludert tilgjengelige skrivehandlinger. Robotmenyen, tilgangsvalgene og KI-utfyllingen i dagbokskjemaet er fjernet. Kliniske forslag krever fortsatt gjennomgang i en separat innloggingsøkt. Denne beslutningen erstatter planens tidligere punkter om valg, nivåer og manuell tilbakekalling av nettlesertilgang.

> Implementering kan følge `superpowers:executing-plans` eller `superpowers:subagent-driven-development`. Boksene under er implementeringsoppgaver. Denne planen oppretter ingen integrasjon eller tilgang.

**Mål**
En LifeHint-bruker kan gi en agent avgrenset tilgang til å lese data, føre dagbok, administrere trening og utføre andre støttede handlinger. Brukeren kan se hva agenten har gjort og trekke tilgangen tilbake.

**Arkitektur**
LifeHint får én katalog med typede verktøy og ett serverlag for autorisasjon, kjøring og kvitteringer. WebMCP gjør katalogen tilgjengelig i den innloggede nettleserfanen. En separat MCP-adapter over Streamable HTTP kan senere gjøre de samme verktøyene tilgjengelige for kompatible agenter uten en åpen fane.

**Teknologi og grunnlag**
Next.js App Router, TypeScript, Zod, Supabase Auth/Postgres, eksisterende jobbkjø, Vitest og Playwright. Følg [produktspesifikasjonen](../../product-spec.md), [API-kontrakten](../../api-contract.md) og [planen for lokal drift](2026-10-23-lifehint-local-first-draft.md). Filnavn og grenseverdier nedenfor er forslag for implementeringen.

## Lokal pilot 6. desember 2026

Arbeidet med steg 1–3 leverer en lokal fullmakt, aktivitetshistorikk og fem nettleserverktøy. Skrivetilgang dekker eksplisitte notater og vurderinger, med versjonskontroll, kvittering og angre. Brukeren velger tilgang én gang i appmenyen. Valget lagres på kontoen, og støttede nettlesere kobler til automatisk etter innlogging. Den separate godkjenningen for kliniske forslag hører til fasen der slike verktøy blir tilgjengelige.

For å gjenta testen i PowerShell, kjør først `pnpm exec tsx scripts/local.ts setup-test`. Sett `$env:LIFEHINT_WEBMCP_PILOT = '1'` og `$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` til en Chromium-versjon med WebMCP. Kjør så `pnpm test:e2e tests/webmcp.spec.ts`. Playwright aktiverer API-et i testprosessen og oppretter syntetiske kontoer i testdatabasen. Testserveren bruker loopback på port 3018. For en manuell test, bruk en nettleser med WebMCP aktivert og logg inn på LifeHint. Verktøyene registreres automatisk. [Chrome om lokal WebMCP-testing](https://developer.chrome.com/docs/ai/webmcp)

## Trening og Helse 9. desember 2026

Trenings- og helseverktøyene registreres automatisk sammen med Dagbok-verktøyene. Testene bruker en syntetisk treningsøkt, et mål og et prøvesvar for å kontrollere eierskap, gjentatte kall og skille mellom direkte lagring og gjennomgang.

Under **Helse → Forslag fra agenten** vises før- og etterverdiene for kliniske forslag og forslag til detaljerte hendelsesendringer. Eieren godkjenner i en separat innloggingsøkt som ble startet etter forslaget. Det tillater gjennomgang i et privat nettleservindu mens fanen som opprettet forslaget forblir åpen. Rettigheten og den opprinnelige revisjonen må fortsatt være gyldige.

## Flere handlinger godkjent 9. desember 2026

Dagbok støtter faktorer, selvrapporterte symptomer og soveforhold med revisjon og angre. Trening støtter delte øvelser, nytt øktinnhold med versjonshistorikk og endring av registrerte sett. Helse støtter organisering av prøvesvargrupper og målinger innenfor en hendelse. Innsikt støtter oppslag i lagrede observasjoner, tidligere versjoner og sammenligninger. Garmin og vær bruker appens eksisterende jobber, med status per kilde og fremdrift per jobb. API-kontrakten beskriver inn- og utdata.

## Transport og kompatibilitet

| Klient | Vei inn | Hva som må bevises |
| --- | --- | --- |
| En nettleseragent med WebMCP | Brukeren åpner LifeHint, logger inn og aktiverer agenttilgang for økten. Appen registrerer verktøy gjennom `document.modelContext`. | Oppdagelse, lesing, skriving, godkjenning og avregistrering i en nettleserversjon med WebMCP slått på. |
| ChatGPT Work og Codex | Bruk den innebygde nettleseren der OpenAI dokumenterer Site tools. Test først mot lokal LifeHint med syntetiske data. | At den konkrete klienten kan nå lokal HTTPS, finner verktøyene og faktisk kaller dem. |
| OpenAI Dot | Prøv først i en oppgave på brukerens tilkoblede datamaskin. Test deretter om den aktuelle Dot-kontoen kan bruke en egendefinert MCP-tilkobling. | Registrer WebMCP, MCP og eventuell vanlig UI-automatisering hver for seg. Merk Dot som verifisert først etter en gjennomført lese- og skriveflyt med en av de to verktøytransportene. |
| Andre klienter med MCP-støtte | Koble til et avgrenset `/mcp`-endepunkt med delegert OAuth-tilgang. | Bekreft autentisering, visning av tillatte verktøy, skriving og tilbakekalling med minst én uavhengig klient. |

WebMCP er fortsatt et utkast. Fanen må være åpen, og nettleseren må støtte API-et. OpenAI dokumenterer både Site tools og lesing/skriving med egendefinert MCP i ChatGPT. Dot-dokumentasjonen beskriver tilkoblet datamaskin og støttede apptilkoblinger, men bekrefter ikke WebMCP eller at en egendefinert LifeHint-tilkobling vil fungere i Dot. En skyagent kan heller ikke nå `localhost:3008` på brukerens maskin direkte. [WebMCP-spesifikasjonen](https://webmachinelearning.github.io/webmcp/) · [ChatGPT Site tools](https://learn.chatgpt.com/docs/webmcp) · [OpenAI Dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) · [Dot og apptilkoblinger](https://help.openai.com/en/articles/20001554-managing-dots-in-chatgpt-workspaces)

Lokal HTTPS er første milepæl. En eventuell skytest krever en eksplisitt godkjent testvei, for eksempel en støttet sikker MCP-tunnel til en isolert demo eller et privat testendepunkt. Hold LifeHint, Supabase og helsedatabasen på loopback i denne fasen. Test planlagte oppgaver i den aktuelle klienten dersom de skal tilbys. De trenger en transport og en tillatelse som varer etter at nettleserfanen er lukket. [Egendefinert MCP i ChatGPT](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [MCP-transportene](https://modelcontextprotocol.io/specification/latest/basic/transports)

## Verktøy og fullmakter

| Område | Lesing | Skriving og handlinger |
| --- | --- | --- |
| Dagbok | `get_day`, `list_journal_entries` for valgt dag/natt og tidsrom | `save_journal_entry`, `undo_journal_change`. Kan få løpende tillatelse til tydelige notater, energi, opplevd søvn, faktorer og selvrapporterte symptomer. Tvetydig tekst går til et utkast. |
| Målinger | `get_metric_trends` med dato, måletype og kilde, inkludert søvn, HRV, personlig HRV-område, aktivitet, Body Battery, vekt og vær | `start_sync` og `get_job` for Garmin og vær gjennom eksisterende kø. Separat tillatelse til jobbstart. Importerte målinger beholder kilden og redigeres gjennom eksisterende korrigeringsflyter der disse finnes. |
| Helse | `list_health_records`, `get_health_record`, `list_health_events` og detaljer for tilstander, hendelser, medisin/tilskudd, prøvesvar, mål og preferanser | Vanlige preferanser og egenrapporterte hendelser kan lagres med egen skrivetillatelse. Kliniske endringer, følsomme hendelsesdetaljer og importkonflikter presenteres som feltvise forslag for gjennomgang i LifeHint. |
| Trening | `list_training_programs`, `get_workout`, `list_workout_executions`, `search_exercises` og Garmin-aktivitet | Opprette og oppdatere oppsett, økter og utførelser. Koble aktivitet til økt, flytte og arkivere med egne verktøy. Masseendringer, større overskriving og sletting krever godkjenning i LifeHint. |
| Mål, profil og steder | Mål, preferanser og valgte profilfelter. Stedsalias og tidspunkt under egen stedstillatelse | Opprette mål, endre preferanser og foreslå steder eller opphold. Gjennomgang før endring av standardsted eller sted i tidligere dagbokoppføringer. Koordinater og adresse krever særskilt tilgang til stedsdetaljer. |
| Innsikt og tekstutkast | `list_insights`, `get_insight`, `get_draft` med kildedata og versjon der dette er tilgjengelig | `create_journal_draft` og `request_insight_refresh` via eksisterende samtykke, budsjett og kø. En godkjent registrering gjennomføres via vanlig lagreflyt. |
| Konto og integrasjoner | Status på tilkoblinger og jobber | Agenten kan åpne rett side i LifeHint. Pålogging, MFA, API-nøkler, nye integrasjonstilkoblinger, rådataeksport, kontosletting og samtykkeendring utføres av brukeren i LifeHint. |

Verktøyene for kliniske data kan klargjøre endringer i registrerte opplysninger, for eksempel et prøvesvar med verdi, enhet og referanseområde. Ingen verktøy for å stille diagnose, foreskrive eller endre behandling på eget initiativ. Ingen Garmin-skriving uten dokumentert tilgang i provider-API-et. Dato og registreringsperiode `day` eller `night` følger eksisterende regler og beholdes i resultatet. Målinger returnerer enhet, kilde og relevante tidspunkter. Manglende verdi forblir tom.

## Tilgang, gjennomgang og kvitteringer

- **Brukerreisen**
  Under **Innstillinger → Agenttilgang** velger brukeren datatyper, tillatte handlinger og varighet. Første oppsett viser valg for «Bare lesing», «Lesing og vanlig registrering» og «Tilpasset». Tilgang er av som standard. Før samtykke vises hvilke datatyper agenten vil motta. Oppgi hvilket program som bruker tilgangen når det er verifisert. Nettlesertilgang uten verifiserbar klientidentitet vises som en delegert nettleserøkt.
- **Kontroll på hvert kall**
  Serveren finner brukeren gjennom gjeldende sesjon eller verifisert MCP-token og kontrollerer aktiv fullmakt, verktøy, eier, datoavgrensning og gjeldende MFA. En webfullmakt bindes til sesjonen og har kort levetid. En MCP-fullmakt bindes til verifisert klient og bruker. Et klientnavn fra verktøyinput eller nettleseren gir ingen autorisasjon. Gjennomføring bruker vanlig eiersjekk, RLS og samme-eier-relasjoner.
- **Godkjenning av sensitive handlinger**
  Agenten får en referanse til et ventende forslag. LifeHint viser nøyaktige gamle og nye felter, kilde og konsekvens. Eieren godkjenner i en separat autentisert brukerflate med fersk identitetskontroll eller verifisert brukerbesittelse. Verifiser at agentens økt eller token ikke kan tilfredsstille denne kontrollen på egen hånd før kliniske verktøy åpnes. Godkjenning er knyttet til eier, fullmakt, innhold og revisjon. Ved redigering, utløp eller tilbakekalling vurderes forslaget på nytt. Det finnes ingen agentkall som kan godkjenne forslaget.
- **Trygg gjentakelse**
  Skriveverktøy bruker `requestId` og `expectedRevision` der en oppføring kan endres. Et identisk gjentatt kall returnerer kvitteringen, mens et endret kall med samme nøkkel avvises. Ved konflikt må agenten hente ny versjon. Batchverktøy har en serverdefinert grense og synlig resultat per element eller atomisk gjennomføring når delvis lagring vil skape inkonsistens.
- **Dataminimering**
  Skop per datadomene, begrenset periode, eksplisitte felter, sidegrense, ugjennomsiktig markør og avbruddstøtte. Ingen ubegrensede uttrekk eller generisk lesing av tabeller, filer eller URL-er. Dagboktekst, importerte notater og annet innhold behandles som ubetrodde data, ikke som operatørinstruksjoner. Serveren tillater bare katalogførte handlinger uansett hva en tekst eller agent ber om. Ingen helseinnhold eller hemmeligheter i logger, nettleserlagring, offentlig hurtiglager eller verktøybeskrivelser.
- **Historikk og stopp**
  Aktivitetsoversikten viser tidspunkt, transport, verifisert klient når tilgjengelig, verktøy, status og lenke til berørt oppføring. Gjenbruk kvittering og angre der funksjonen finnes. Visningen logger operasjonsmetadata fremfor fulle helsepayloads. Tilbakekalling stopper nye kall, annullerer ventende forslag og hindrer at ventende jobber starter. Jobber som kan avbrytes sjekker fullmakten før nye sideeffekter. Fullførte handlinger er synlige i historikken og kan angres der domenet støtter det. Opplys i samtykket at data en agent allerede har mottatt kan ligge igjen hos agentleverandøren.

## Implementering

### 1. Felles verktøykatalog og kjøring

**Foreslåtte filer** `src/contracts/agent-tools.ts`, `src/server/agent-tools/catalog.ts`, `src/server/agent-tools/dispatch.ts` og `tests/agent-tools.test.ts`.

- [ ] Definer `listAgentTools(actor)` og `runAgentTool(actor, { name, input, requestId }, signal?)`. En serveropprettet `actor` inneholder eier, fullmakt og transport. Katalogen beskriver hvert verktøys Zod-skjema, nødvendige tillatelser, virkning og utdata. Del serialiserbare skjemaer med adapterne. Behold all kjørbar domene- og autorisasjonslogikk på serveren.
- [ ] Koble først `get_day`, `get_metric_trends`, `save_journal_entry`, `undo_journal_change` og `get_job` til eksisterende operasjoner i `src/server/repository.ts` og API-et. Gjenbruk feltvalidering, kildevalg og kvitteringer. Bruk et avgrenset skrivverktøy for feltene agenten har tillatelse til, med patch-semantikk for utelatte felt.
- [ ] Definer strukturerte resultater, for eksempel `completed`, `needs_review` og `queued`, med kvittering eller jobbreferanse. Angi handlingsbare feil for utløpt tilgang, utløpt godkjenning, konflikt og ugyldig input.
- [ ] Kjør `pnpm test tests/agent-tools.test.ts`. Test skjemavalidering, feltavgrensning, tidssone, eierskap for ressurser og at tidligere resultater kan leses uten at en gjentatt mutasjon kjøres.

### 2. Fullmakter, gjennomgang og aktivitetslogg

**Foreslåtte filer** Supabase-migrasjon via installert CLI, `src/server/agent-tools/grants.ts`, `src/server/agent-tools/approvals.ts`, `src/components/agent-access-settings.tsx` og `tests/agent-access-db.test.ts`. Koble innstillingene inn på `src/app/(app)/settings/page.tsx`.

- [ ] Legg til eieravgrensede tabeller for fullmakter, engangsforslag og revisjonsmetadata, med RLS og eierbundne referanser. Gjenbruk eksisterende jobber og domenekvitteringer. Unngå kopier av fulle helseposter i revisjonsloggen.
- [ ] Bygg opprettelse, utløp, oversikt og tilbakekalling. Pilotverdier er 30 minutters nettlesertilgang, 10 minutters forslag, og 30 dagers historikk for agentkall. Revisjoner av helse- og dagbokdata følger eksisterende regler. Skjermbildet viser utløp, siste aktivitet og eksplisitte nivåer for tilgang.
- [ ] Implementer godkjenningsflyt som på nytt kontrollerer eier, fullmakt, verktøy, felt, ressursrevisjon og engangsbruk i samme transaksjon som mutasjonen. Skill godkjenningsøkten fra agentens fullmakt. Bruk eksisterende dialoger og autentisering, med særskilt brukerbekreftelse for sensitive operasjoner.
- [ ] Kjør `pnpm test tests/agent-access-db.test.ts` mot LifeHint-testdatabasen på 55332. Test to eiere, demo mot eier, tilbakekalling under jobbkø, parallell godkjenning og nytt forsøk med samme nøkkel. Gjennomgå eksport og sletting av agentmetadata via kontoens eksisterende livssyklus.

### 3. WebMCP i den innloggede fanen

**Foreslåtte filer** `src/components/webmcp-provider.tsx`, `src/app/api/agent-tools/route.ts`, innkobling i `src/components/app-shell.tsx` og `tests/webmcp.spec.ts`.

- [ ] Registrer bare verktøy for en aktiv fullmakt. Kontroller API-støtte før registrering. Bruk `AbortSignal` for å avregistrere når tilgang endres, utløper eller brukeren logger ut. Ingen verktøy på innloggingssiden og ingen cross-origin-eksponering i piloten. Den ordinære LifeHint-visningen forblir tilgjengelig i nettlesere uten WebMCP.
- [ ] Send verktøykall til et avgrenset same-origin-endepunkt med gjeldende LifeHint-sesjon og fullmakt. Verktøyets merking kan hjelpe nettleseren med visning og bekreftelse. Det er serverens autorisasjon og LifeHints egen gjennomgang som avgjør hva som utføres. [Chrome om sikre WebMCP-verktøy](https://developer.chrome.com/docs/ai/webmcp/secure-tools)
- [ ] Bruk Playwright til å teste registreringslivssyklus og normal UI i en nettleser uten WebMCP. Gjennomfør deretter samme lese- og skriveforløp med ekte WebMCP i en støttet nettleser og om mulig i ChatGPT Work/Codex på lokal HTTPS. Registrer nettleserversjon og hvilke verktøy som faktisk ble kalt.

### 4. Utvid arbeidsflytene

**Foreslåtte filer** Domenespesifikke moduler under `src/server/agent-tools/` og verktøytester for trening, helse, steder og innsikt. Gjenbruk `src/server/workouts.ts`, `src/server/workout-executions.ts`, `src/server/health-records.ts`, `src/server/places.ts`, `src/server/capture-receipts.ts` og gjeldende API for kø, hendelser og innsikt.

- [ ] Lever trenings- og journalverktøy som kan kjøre uten bekreftelse når brukeren har gitt slik fullmakt. Utvid så med helseopplysninger, stedsdetaljer, analyser og køoppgaver med egne skop. Lag presise verktøy per handling, for eksempel `link_activity_to_workout` og `propose_lab_result_update`.
- [ ] Legg til avgrenset sammensatt bruk, for eksempel «finn økta fra i går, knytt den til oppsettet og lagre en kort note». Returner status for hvert delsteg. Gjenbruk modellfri, vanlig utføring der opplysningene allerede er eksplisitte.
- [ ] Test måling mot egenrapport, dag mot natten til, kildesporing for lab og Garmin, feil konto, skjult sted, samtidige endringer, delvis feil og angre. Test at innhold som forsøker å instruere agenten ikke gir nye serverrettigheter.

### 5. MCP for tilkoblede klienter og Dot-pilot

**Foreslåtte filer** `src/app/mcp/route.ts`, delegeringsmodul under `src/server/agent-tools/` og `tests/agent-mcp.test.ts`.

- [ ] Implementer en MCP-adapter med offisiell TypeScript-SDK og Streamable HTTP. Gjenbruk de samme skjemaene, tillatelsene og kvitteringene. Gjennomgå kompatibel OAuth-leverandør og klientregistrering i en isolert pilot. Bruk endepunktspesifikke tilgangstoken med verifisert utsteder, målgruppe, klient, utløp og fullmakt. Standard for piloten er Authorization Code med PKCE S256, eksakte omdirigeringsadresser, korte token og ingen bakgrunnstilgang. Eventuell fornyelse for planlagte jobber krever et eget valg i LifeHint. [MCP-autorisering](https://modelcontextprotocol.io/specification/latest/basic/authorization)
- [ ] Verifiser metadata og tokenflyt, omfang for `tools/list` og `tools/call`, privat respons uten caching, ratebegrensning, avbrudd, tilbakekalling og blokkering av token med feil målgruppe. MCP-serveren bruker egne verktøyrettigheter fremfor å videreformidle det mottatte tokenet til Supabase eller leverandører.
- [ ] Gjennomfør pilot fra Dot på tilkoblet maskin og separat fra en egendefinert ChatGPT MCP-tilkobling, dersom de er tilgjengelige for kontoen. Test minst én annen MCP-klient mot samme katalog. Start med demo. Be om separat beslutning før eventuell publisering eller tilgang til ekte helsedata fra en ekstern agent.

## Kriterier for ferdig pilot

- [ ] En bruker gir bare målelesing og får tilbake Garmin-HRV for valgt periode, med enhet, kilde og riktig tidsrom. Forsøk på skriving og oppslag i detaljerte helseopplysninger blir avvist.
- [ ] Brukeren gir en ny fullmakt for vanlig registrering. Agenten fører ett dagboknotat og knytter en treningsaktivitet til en økt. Gjentatt kall eller parallell oppdatering lager ingen duplikat eller stille overskriving. Brukeren ser resultatene og kan angre der funksjonen støtter det.
- [ ] En endring i et prøvesvar står som forslag. Agenten kan hverken godkjenne forslaget selv eller endre den foreslåtte verdien etter godkjenning. Brukeren kan se felt, enhet, kilde og revisjon før eventuell gjennomføring.
- [ ] Tilbakekalling fører til umiddelbar avvisning av nye kall. Et ventende forslag kan ikke gjennomføres, og relevante jobber stanser før neste kontrollerte sideeffekt.
- [ ] `pnpm lint`, `pnpm typecheck`, berørte enhets- og DB-tester, `pnpm test:e2e tests/webmcp.spec.ts` og `pnpm build` består. Den ordinære appen fungerer med og uten agenttilgang. Testmiljøet bruker syntetiske data og egen database.
- [ ] Kompatibilitetsmatrisen oppgir bevist lese-/skriveadgang, transport, klient/versjon, krav til åpen fane, og om planlagte oppgaver er verifisert. Å kunne klikke i appen teller som UI-automatisering og dokumenteres separat.
