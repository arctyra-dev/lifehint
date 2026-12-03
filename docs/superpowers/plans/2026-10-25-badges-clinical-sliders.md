# Badge-layout og visuelle profilvalg

Omfanget er de seks kommentarene om faktorbadges, gjentatte lagringsmeldinger og profilens skalaer.

- La faktorbadges flyte med wrapping over hele seksjonsbredden. Vis faktornavnet tydelig og detaljene på egen linje med mindre tekst. Behold tilgjengelig navn, tastaturbetjening og eksisterende faktorutkast.
- Fjern journalens permanente kvitteringsrad med dato/kilde/angre og standardteksten om automatisk lagring. Bekreft lagring med toast og skjermlesermelding. Feil, konflikter og nødvendige beskjeder om ulagrede endringer beholdes. Serverens revisjoner og angre-API påvirkes ikke.
- Fjern preferansekortenes synlige suksesslinje og tomme statusplass. Vanlig lagring skal ikke flytte kortene; feil og konflikter kan vise nødvendig veiledning.
- Erstatt alvorlighetsgrad og hyppighet med visuelt merkede skyvefelt med trinn, valgt tekst, farger og tastaturstøtte. Behold dagens verdier og eksplisitt «Ikke oppgitt». Åpning og fokus bekrefter ingen opplysninger.
- Ordne bare hyppigheter som har naturlig rekkefølge. «Ved behov» og «Annen hyppighet» for medisiner/tilskudd forblir separate valg. Uavklarte kildeverdier blir ikke oversatt automatisk.
- Kontroller lagringskø, retry/konflikt, stabil preferanse-layout, mus/touch/tastatur, ukjente/eldre opplysninger, alle temaer, mobil og 200 prosent zoom. Kjør lint, typecheck, isolerte enhets-/databasetester, relevante nettlesertester og produksjonsbygg.

Arbeid og faktisk verifikasjon føres i den ignorerte koordinatorledgeren. Ingen migrering, nye kliniske verdier eller flytting av private opplysninger inngår.

Oppfølging: alternative skala-valg skal ha tydelig knappflate, og hendelsers symptomstyrke gjenbruker skyvefeltet med eksisterende 1–5/null-verdier. Eksplisitt «Avbryt» forkaster lokale helse-/hendelses-/faktorutkast direkte; navigasjonsvern og sperrer rundt uavklart lagring beholdes. Kontroller ingen skriving ved avbryt, bevarte symptomdetaljer, valgt/ukjent styrke og fokus ved gjenåpning.
