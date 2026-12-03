# Versjoner og gjennomføringer av trening

Status: godkjent av brukeren for implementering, 26. oktober 2026.

## Hensikt og avklart omfang

Brukeren ønsker å gjenbruke treningsprogrammer og økter med forskjellige vekter/repetisjoner fra gang til gang, og gjøre varige endringer som øvelsesbytte og ny rekkefølge. Brukeren har også valgt at gjennomføringer skal kunne registreres manuelt uten Garmin.

Forslaget skiller derfor mellom øktmal, uforanderlig innholdsversjon og datert gjennomføring. Eksisterende treningsoppsett er beholdere for flere øktmaler. Også oppsett får lesbar versjonshistorikk som viser hvilke øktversjoner de inneholdt.

## Alternativer og anbefaling

1. **Faste innholdsversjoner og egne gjennomføringer (anbefalt).** Stabil adresse og samlet historikk for økten, nye øvelsesvalg lagres i en ny versjon, og hver gjennomføring viser versjonen som faktisk ble valgt. Dette passer dagens uforanderlige kildeinnhold og revisjonskontroll.
2. Kopiere hele økten ved hver bruk. Enklere lagring, men mange nesten like økter, splittet historikk og uklart skille mellom programendring og dagens verdier.
3. Redigere malen og beholde bare teknisk endringslogg. Mindre ny struktur, men vanskeligere å velge tidligere opplegg og dokumentere hvilken plan som lå til grunn for en gjennomføring.

Alternativ 1 er koordinatorens anbefaling. Den bekreftede preferansen for manuell gjennomføring er et brukerkrav; øvrige detaljer nedenfor er konkrete implementeringsvalg som kan korrigeres før bygging.

## Brukerflyt

- Øktsiden viser gjeldende versjonsnummer, «Bruk økten», «Ny versjon» og tidligere versjoner. Historisk versjon kan åpnes, brukes eller være utgangspunkt for neste versjon. Nyeste versjon forblir standardvalget.
- «Ny versjon» åpner eksisterende øktredigering med navn, øvelser, rekkefølge, veiledningslenker, format og opplegg forhåndsutfylt. Lagring lager neste versjon atomisk. Uendrede data gir ingen ny versjon. Eldre versjoner og gjennomføringer endres ikke.
- Fullført direkte flytting av øvelser på øktsiden lager også en ny innholdsversjon. Avbrutt flytting gjør ingen lagring. Dermed blir rekkefølge en del av det versjonerte opplegget.
- «Bruk økten» åpner en gjennomføring med valgfri dato/tidssone, merknad og egne verdier for hver øvelse: vekt i kg, sett, repetisjoner, varighet og dropsett. Dato/tid er påkrevd ved lagring; standard er nå og brukerens tidssone. Tall fra planen vises som referanse; de blir ikke automatisk til bekreftet utført trening. Gjennomføringen kan i tillegg bruke en tidligere gjennomførings verdier som et eksplisitt utgangspunkt. Manglende verdier betyr ukjent.
- Vanlig vekt i kg tilbys også i malen, ikke bare i dropsett. Null kg er et eksplisitt valg; det er forskjellig fra tomt felt. Ingen dosering beregnes eller foreslås automatisk.
- Gjennomføringer vises med dato, versjon og registrerte verdier, kan åpnes og rettes med revisjonskontroll, og kan slettes etter et uttrykkelig valg. Rettelser bevares i revisjonshistorikken. Registrerte verdier er brukeropplysninger, aldri Garmin-bekreftede enkeltøvelser.
- En gjennomføring kan knyttes til én eid Garmin-aktivitet. Koblingen kan endres/fjernes uten å endre registrerte øvelsesverdier. En Garmin-aktivitet kan ha høyst én gjennomføring. Samme trening telles én gang når manuell registrering og Garmin-kobling representerer samme gjennomføring.
- Eksisterende Garmin-koblinger bevares og får et eksplisitt startpunkt for hvilken versjon de peker på. De får ingen oppdiktede utførte sett/repetisjoner/vekter.
- Oppsettets historikk viser navn og øktversjoner ved endringen. Endring av navn, medlemskap eller en medlemsøkts innhold oppretter et nytt oppsettssnapshot. Arkivstatus er separat administrativ tilstand. Historiske oppsett kan åpnes og deres økter brukes enkeltvis; dette arbeidet innfører ingen samlet flerdagers gjennomføring av et helt oppsett.
- Arkiverte oppsett/økter/versjoner og gamle gjennomføringer forblir lesbare. Nye gjennomføringer og nye versjoner krever at økten og dens nåværende oppsett er aktive; eldre innholdsversjoner innenfor en aktiv økt kan brukes.

## Datamodell og bakoverkompatibilitet

- `workout_templates` beholder identitet, opprinnelig innholds-JSON og importbevis. Ny versjonstabell lagrer komplette snapshots med eid mal-ID, sekvensnummer, navn, øvelser, format, rekkefølge og known-at. En stabil maladresse returnerer nyeste innholdsversjon; et eksplisitt versjonsvalg returnerer historisk innhold. Tekniske `revision`-verdier og innholdsversjonsnummer er forskjellige ting.
- `workout_program_versions` lagrer eide oppsettssnapshots med navn og referanser til bestemte eide øktversjoner. Snapshot-referanser kontrolleres mot samme eier i databasen.
- `workout_executions` lagrer eier, eksakt øktversjon, observert tidspunkt, lokal dato/tidssone, known-at, registrerte øvelsesverdier og merknad. Bare validerte, versjonstilhørende øvelsesposisjoner kan brukes; øvelsesidentitet og plan kommer fra serverens snapshot. Valgfri Garmin-kobling har samme-eier-FK og unik aktivitet. Revisjoner og idempotente kvitteringer følger eksisterende mønster.
- Første migrering oppretter versjon 1 fra dagens lagrede økter, inkludert dagens separate rekkefølge. Dette er et migreringssnapshot av gjeldende opplegg, ikke en påstand om at gamle aktiviteter opprinnelig ble utført med denne rekkefølgen. Eldre koblinger merkes som versjonstilknytning etablert ved migrering, med historisk originalkobling/audit bevart.
- Endringer skal ikke omskrive kildehash, originaløvelser, gamle importkvitteringer eller kjente helseanalyser. Nye tabeller følger eksport og kontosletting. Ved Garmin-frakobling med sletting fjernes aktivitetshenvisningen, mens selvstendige manuelt registrerte treningsdata bevares.
- Gjennomgåtte importlenker med opprinnelig `templateId + exerciseIndex` må fortsatt åpne originalt innhold og riktig originaløvelse, selv når den stabile øktadressen ellers viser nyeste versjon. De får et eksplisitt originalversjonsvalg; de skal aldri følge en senere erstattet øvelse som om den var importert kildebevis.
- Første oppsettssnapshot beskriver bare medlemskap kjent ved migrering. Bytte av medlemsøktens innholdsversjon og oppsettssnapshot skjer i samme transaksjon. Flytting av en økt lager snapshots for begge berørte oppsett. Migrerte Garmin-koblinger holdes tydelig atskilt fra selvstendige manuelle treningsregistreringer, også i eksport, revisjoner og sletting.
- Ingen nye skytjenester, avhengigheter, nettleserlagring eller private data i git. Eksisterende arbeidskopi og avhengigheter beholdes. Ny migrering lages med installert Supabase CLI og prøves først på isolert LifeHint-testdatabase 55332. Bare koordinatoren anvender den på utviklingsbasen 55322, uten reset.

## Atomisitet og tilgang

Alle lesinger og skrivinger autentiseres, avgrenses til eier og beskyttes med RLS og samme-eier-referanser. Direkte nettleserskriving forblir sperret. Innholdsversjoner er uforanderlige, mens gjennomføringsrettelser auditeres. Nye versjoner, gjennomføringer og oppsettssnapshots opprettes transaksjonelt under eksisterende eierlås, med forventet revisjon og unik request-ID. Konflikt viser en tydelig melding og bevarer utkastet; gjentatt forespørsel kan ikke opprette dobbeltdata. Gamle versjonsvalg må valideres på serveren og ikke utledes fra innsendte øvelsesnavn.

## Verifikasjon og avgrensning

Skjema-/databasetester dekker versjonsisolasjon, samme-eier/RLS, historiske opplegg, samtidige endringer, gjentatte kall, manglende/null/desimal vekt, arkivering, unik Garmin-kobling, eksport/sletting og bevaring av originale importbevis. Nettlesertester dekker ny versjon, øvelsesbytte/rekkefølge, to forskjellige gjennomføringer av samme versjon, manuell registrering, eksplisitt gjenbruk av tidligere tall og gammel historikk etter senere endring. Desktop/mobil og lys/mørk/system kontrolleres visuelt. Kjør lint, typecheck, relevante isolerte tester og produksjonsbygg, med uavhengig gjennomgang.

Dette er et sammenhengende funksjonsarbeid i treningsdelen. Tale, automatisk treningsrådgivning, per-sett analyse, direkte Garmin-øvelseslogging og endring av øvrige integrasjoner inngår ikke. Implementeringsplanen skrives etter godkjenning av dette forslaget.

Uavhengig byggbarhetsgjennomgang er fullført. Ingen vesentlige ubesvarte produktspørsmål; kravene om originale importlenker, tydelig migreringsgrunnlag og atomiske oppsettssnapshots ovenfor er tatt inn etter gjennomgangen.
