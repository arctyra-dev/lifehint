# Fold Kobber i LifeHint

Godkjent av brukeren 9. desember 2026. Planen inkluderer gradienter og skygger, varmere flater og markører i diagrammer.

## 1. Felles tema og dybde

- [x] Oppdater `src/app/globals.css` med varme nøytraler, temavise merkevarefarger, graderte flater og myke skygger. Bruk varm sidebakgrunn og lette graderinger langs toppen av appskallet og innloggingen. Gi kort, dialoger og flytende flater ulike nivåer av dybde.
- [x] La primærknapper gå fra plomme mot en dempet fiolettrosa i lyst tema, og fra fersken mot støvet rosa i mørkt tema. Bruk en svak gradient og skriftvekt til å vise aktiv navigasjon og valgte faner. Sørg for tydelig fokus og egne visuelle tilstander for sekundære og destruktive knapper.
- [x] Oppdater nettleserens temafarge, PWA-manifestet og frakoblet visning til samme palett.

## 2. Journal, Innsikt og målinger

- [x] Gi dagkortet en kobbertonet gradient og nattkortet en kjølig blåfiolett gradient. Bruk ikon, overskrift og full ramme til å skille dem. Gjenbruk flatene i I dag og på datosider i Dagbok.
- [x] Fremhev dagsobservasjonen og den nyeste ordinære observasjonen i Innsikt med en dempet merkevaregradient. Bruk eksisterende betegnelser for datadekning, usikkerhet og type vurdering.
- [x] Gi aktivt datapunkt og hjelpelinje i Måletrender en kobbertone med en synlig ring. Gi dataserier, søvnfaser og referanseområder egne farger, etiketter og eksisterende linjemønstre.
- [x] Bruk de delte stilene i Helse, Trening og Innstillinger. Bruk egne semantiske farger og etiketter for feil, synkronisering, alvorlighetsgrad, arkivering og sletting.

## 3. Verifisering og dokumentasjon

- [x] Kontroller gradienter, skygger, aktive valg og fokustilstand i de eksisterende nettlesertestene. Beregn kontrast ved endepunktene i tekstbærende gradienter og inspiser temaene på mobil og skrivebord med syntetiske data.
- [x] Kjør lint, TypeScript, relevante tester og produksjonsbygg. Oppdater designreferansen og verifiser den lokale forhåndsvisningen.

Lint, typesjekk, produksjonsbygg, 25 Playwright-tester og 13 enhetstester besto. Kontrollerte aktivt målepunkt i begge temaer på port 3008. Hovedknappens laveste beregnede tekstkontrast ved gradientendepunktene var 6,67:1 i lyst tema og 7,26:1 i mørkt tema. [Designreferanse](../../../design.md)

## Seksjonsnavigasjon og videre vurderinger

- [x] La til myk rulling til seksjoner, med direkte hopp ved redusert bevegelse og for «Hopp til innhold». Bekreftet rulling, lenkemål og tastaturfokus med fire nettlesertester på produksjonsbygget på port 3008. Seks relevante enhetstester, lint, typesjekk og produksjonsbygg besto.
- [x] Ga aktivt navigasjonsikon merkevarens aksent. Natt og søvn bruker blåfiolett, dag og energi bruker kobber. Menypunktene rundt det aktive bruker dempet farge.
- [x] Innførte fem navngitte valg for søvn og energi med måne og batteri ved spørsmålene. Kontrollerte at eksisterende tall vises med riktig navn, og at et fjernet svar lastes inn igjen uten markering.
- [x] Kjørte lint, typesjekk, produksjonsbygg, 34 unike nettlesertester med syntetiske API-svar og 7 enhetstester. Kontrollerte ikonfarger og treffflater ved 320, 390 og 1440 px, og temaene system, lyst og mørkt. Oppdaterte den lokale forhåndsvisningen på port 3008. Testene for faktisk innlogging og databasekjøring ble ikke kjørt i denne runden.
