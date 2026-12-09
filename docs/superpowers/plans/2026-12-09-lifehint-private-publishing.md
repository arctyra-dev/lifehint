# Privat publisering av LifeHint

- [x] Krev forhåndsopprettede profiler i skyen. Automatisk opprettelse av lokal eier er begrenset til lokal Supabase. Enhetstestene dekker begge tilfeller.
- [x] Beskytt de private skjermene på serveren ved publisering. Begge syntetiske skyidentiteter besto enhetstestene med e-postkode alene. En anonym forespørsel blir avvist før databasen leses.
- [x] Dokumenter opprettelse av to brukere, Supabase Auth med Resend SMTP og første Vercel-publisering.
- [x] Lint, typesjekk, fem målrettede enhetstester og fem nettlesertester mot den isolerte LifeHint-testdatabasen besto. Produksjonsbygg med Webpack besto både med lokal og syntetisk skyinnstilling. Skymodus ble kontrollert i Chromium på lyst skrivebord og mørk mobil, også med systemtema. Standardbygget med Turbopack ble avbrutt etter at kompileringen ble stående.
- [ ] Verifiser isolasjon mellom to reelle skykontoer og de gjenstående integrasjonene på det publiserte oppsettet. Køarbeideren kjøres og er verifisert på Vercel med Supabase Cron.

## Oppsett av midlertidig domene

- [x] Bekreftet at Cloudflare-sonen `thr.dev` er aktiv, at `lifehint.thr.dev` ikke har en egen DNS-post, og at Resend har verifisert `thr.dev` for utsending.
- [x] Bekreftet at det separate Vercel-teamet THR-dev bruker Hobby.
- [x] Bekreftet tilgang til det dedikerte prosjektet med lokal Supabase CLI, og verifiserte nytt prosjektvisningsnavn `LifeHint`.
- [x] La `lifehint.thr.dev` til LifeHint-prosjektet i Vercel og verifiserte prosjektets CNAME hos Cloudflare. HTTPS svarer fra Vercel. Domenet returnerer 404 frem til en produksjonsversjon blir publisert.
- [x] Gjenbrukte det eksisterende Supabase-prosjektet etter godkjenning. Flyttet 13 gamle tabeller og sammendragsvisningen til skjemaet `lifehint_legacy_archive`, uten tilgang for appens API-roller. Verifiserte 1 038 arkiverte aktivitetsrader og tom ny aktivitetstabell.
- [x] Brukte 29 versjonerte migrasjoner uten å koble det lokale repoet til skyen. Verifiserte aktiv RLS og opprettet LifeHint-profilen til den ene eksisterende, bekreftede Auth-brukeren. Auth Site URL, lukket registrering, OTP-mal og Resend SMTP-vert er konfigurert.
- [x] Verifiserte at alle fire Supabase-variablene eksisterer i Vercel Production. Databaseforbindelsen feiler fremdeles, se nedenfor.
- [x] Publiserte webappen på `lifehint.thr.dev`. Verifiserte HTTPS, innloggingssiden på mobil og skrivebord, lys/mørk/systemtema, omdirigering fra privat side og HTTP 401 på datatilgangen uten sesjon.
- [x] Publiserte på nytt etter at `DATABASE_URL` ble korrigert. Verifiserte databaseoppslag gjennom kodeendepunktet på `lifehint.thr.dev`, at feil kode ble avvist, og at private ruter fortsatt krever innlogging. Publisering `dpl_9bGN1o3eEfGMxz5v6uSaT4U2st57` er klar i Vercel.
- [x] Eier bekreftet mottak av e-postkode og innlogging på det publiserte domenet.
- [x] Kopierte eierens lokale LifeHint-data til den bekreftede skykontoen. Kontrollerte innhold og radantall etter commit, og verifiserte at databasepolicyen ga eierens sesjon lesetilgang og avviste anonym tilgang. Overførte et avgrenset sett nyere vurderinger med opprinnelige beregningsgrunnlag for å holde databasen innenfor gratisnivået.
- [x] Tilpasset den eksisterende køarbeideren til en serverbeskyttet Vercel-rute med tidsfrist. Lint og typesjekk besto. Sju målrettede tester besto, tre integrasjonstester uten tilkoblet testdatabase ble hoppet over.
- [x] Aktiverte den versjonerte Cron/pg_net-migrasjonen i LifeHint-prosjektet. Hemmeligheten er lagret i Vercel Production og Vault. Eier godkjente uttrykkelig flytting av Garmin-nøkkelen fra lokal Vault til LifeHint Vault.
- [x] Produksjonsbygg og publisering via Vercel CLI med kildearkiv besto. Verifiserte en fullført Garmin-kjede med sju dagdeler og aktivitetshenting, automatisk forsøk ved midlertidig feil, oppdatert synktidspunkt og tom ventekø. Supabase Cron mottar HTTP 200. Publisering `dpl_PWeXsBQx1TQhBsRCLKbdr7XkKxrj` er klar på `lifehint.thr.dev` og bruker designbasen `f9b291a` med den publiserte innloggingskoden og den nye arbeideren.
- [x] Verifiserte etter publisering at innloggingssiden svarer 200 og at både arbeideren og dags-API-et avviser anonyme kall med 401. API-publisering ga `invalid_zip_file`. CLI-publisering med `--archive=tgz` lyktes.
- [x] Samlet dagens innlogging, skyarbeider og WebMCP/journalendringer i `2d728b6`, pushet til main og publiserte samme revisjon. Brukte faktorkoblingsmigrasjonen i produksjon etter uttrykkelig godkjenning. Lint, typesjekk og 13 målrettede tester besto. Rettet venting på fokus og verktøyregistrering etter bytte av økt i testhjelperen. Alle seks WebMCP-nettlesertester besto deretter i det isolerte testoppsettet.
