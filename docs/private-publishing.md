# Privat publisering på lifehint.thr.dev

LifeHint bruker Vercel til webappen, et eget Supabase-prosjekt til Auth og data, og Resend til å sende engangskoder. De to brukerne opprettes administrativt og får hver sin profil. Brukere med en aktiv autentiseringsapp må også bekrefte innloggingen med den.

## Supabase og Resend

1. Bruk et Supabase-prosjekt som er dedikert til LifeHint. Bruk repoets migrasjoner ved oppsett, og hold eventuell forhåndsvisning og syntetiske testdata adskilt fra produksjon.
2. Sett Auth sin **Site URL** til `https://lifehint.thr.dev`. Slå av åpen registrering og anonym innlogging. Behold e-post som innloggingsmetode.
3. Bruk det verifiserte avsenderdomenet `thr.dev` i Resend. Opprett en Resend-nøkkel med sendetilgang for domenet. I **Authentication → Email → SMTP Settings** i Supabase bruker du `smtp.resend.com`, port `465`, brukernavn `resend` og Resend-nøkkelen som passord. Bruk en avsender på det verifiserte domenet, for eksempel `lifehint@thr.dev`. [Resend SMTP](https://resend.com/docs/send-with-smtp) · [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp)
4. Bruk teksten fra [LifeHints e-postmal](../supabase/templates/magic_link.html) i Supabase-malen **Magic link or OTP**. `{{ .Token }}` gir en kode som kan tastes inn på `/login`.
5. Opprett hver av de to kontoene i **Authentication → Users** med bekreftet e-postadresse. Opprett en LifeHint-profil for hver Auth-bruker med SQL-blokken nedenfor i det dedikerte prosjektet. Bruk ID-ene fra Auth-visningen. Kontoene kan deretter be om kode i LifeHint. [Supabase om e-postinnlogging](https://supabase.com/docs/guides/auth/auth-email-passwordless)

```sql
insert into public.profiles (user_id, display_name, time_zone)
values
  ('<ID for første Auth-bruker>', '<visningsnavn>', 'Europe/Oslo'),
  ('<ID for andre Auth-bruker>', '<visningsnavn>', 'Europe/Oslo')
on conflict (user_id) do nothing;
```

## Vercel

1. Bruk det dedikerte LifeHint-teamet og Next.js-rammeverket på Vercel. Bruk en ren utsjekk av den gjennomgåtte revisjonen ved CLI-publisering.
2. Sett `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` og de serverinterne verdiene `DATABASE_URL` og `SUPABASE_SERVICE_ROLE_KEY` fra produksjonsprosjektet. Kontosletting bruker den sistnevnte. Bruk Supabase sin transaksjonspooler med TLS for Vercel. Resend-nøkkelen settes i Supabase. [Databasetilkoblinger](https://supabase.com/docs/guides/database/connecting-to-postgres)
3. Sett eventuelle nøkler til OpenAI og vær som serverhemmeligheter der funksjonene kjøres. Webappen bruker dem også til å avgjøre hvilke funksjoner som vises. Bruk separate testverdier for forhåndsvisninger.
4. Test på det publiserte oppsettet at en direkte forespørsel til en privat side krever innlogging, at begge testbrukere får innloggingskode, og at hver konto bare kan lese og endre egne data. Test Garmin-tilkobling og synkronisering fra hver konto før ordinær bruk.
5. Legg `lifehint.thr.dev` til Vercel-prosjektet. Bruk CNAME-målet Vercel oppgir for prosjektet, og legg inn posten som **DNS only** i Cloudflare. Bekreft domenet og HTTPS i Vercel. Bruk et separat testprosjekt til forhåndsvisninger.

## WebMCP Origin Trial

1. Registrer `https://lifehint.thr.dev` som førstepartsopprinnelse i Chrome-portalen. Bruk hele HTTPS-opprinnelsen uten sti eller jokertegn. Eieren logger inn og godkjenner vilkårene. [Registrer WebMCP Origin Trial](https://developer.chrome.com/origintrials/#/register_trial/4163014905550602241)
2. Sett den utstedte verdien som `LIFEHINT_WEBMCP_ORIGIN_TRIAL_TOKEN` i Vercel Production og bygg på nytt etter godkjenning. Verdien sendes i `Origin-Trial`-headeren ved dokumentnavigasjon på `lifehint.thr.dev`. En tom variabel lar prøveordningen være av. En forhåndsvisning trenger en egen token utstedt for den opprinnelsen og en egen vertsregel.
3. Etter publisering, kontroller at Chrome DevTools viser WebMCP-prøven som aktiv for det innloggede dokumentet, og hent bare verktøylista i Dot. For å avslutte prøveordningen, fjern variabelen og bygg på nytt. [Sjekk Origin Trial-status i Chrome DevTools](https://developer.chrome.com/docs/web-platform/origin-trial-troubleshooting/)

## Automatisk købehandling i skyen

Supabase Cron kaller `POST /api/internal/worker` hvert minutt. Vercel-funksjonen bruker den eksisterende køarbeideren og behandler én jobb per kall. Planleggeren legger inn Garmin-synk hver tredje time for tilkoblede kontoer. Tidspunktet data blir tilgjengelig avhenger også av at enheten har lastet opp til Garmin.

Sett en tilfeldig serverhemmelighet i Vercel Production som `LIFEHINT_WORKER_SECRET`. Lagre samme verdi i Supabase Vault som `lifehint_worker_secret`, og nettstedets HTTPS-opprinnelse som `lifehint_worker_origin`. Bruk migrasjonen `20261209133743_cloud_worker_schedule.sql`. Kall uten korrekt hemmelighet avvises før databasen leses. Hemmeligheten skal oppbevares utenfor Git.

Garmin-nøkkelen lagres separat per bruker i Vault gjennom appens tilkoblingsflyt. En første tilkobling leser opptil 90 dager. Senere oppdateringer leser de siste sju dagene for å fange opp reviderte data. Køens leier og forsøk ved feil videreføres i skyen. Innstillinger for OpenAI og vær må konfigureres separat når disse integrasjonene skal brukes.
