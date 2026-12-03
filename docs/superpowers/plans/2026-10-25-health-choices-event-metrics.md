# Profilvalg og målinger ved hendelser

Godkjent omfang: seks kommentarer om faktordetaljer, radiofelt, datofelt, Garmin-diagrammer og stabile preferanser. Ingen nye private helseopplysninger skal omklassifiseres i dette passet.

## Gjennomføring

1. Faktorutkast beholder flervalg og eksplisitt lagring. Valgt faktor vises med checkmark og et direkte, valgfritt detaljfelt. Tom tekst betyr ja. Historiske nei/ukjent omskrives ikke ved åpning eller avbryt.
2. Alvorlighetsgrad og hyppighet får faste, tastaturtilgjengelige radioalternativer. Bare aktivt valg bekrefter eldre opplysninger. Start/slutt erstatter det generelle datofeltet for tilstander og medisiner/tilskudd; skjult dato utelates fra oppdateringen.
3. Preferanser beholder rekkefølge, React-identitet, fokus og statusplass under metadataoppdatering. Serveren bruker deterministisk rekkefølge ved like opprettelsestider. Konflikter beholder lokale valg.
4. Et autentisert endepunkt viser eierens eksisterende Garmin-data innenfor hendelsens kalenderdatoer, med samme kanoniske kildevalg som øvrige visninger. Ingen direkte providerkall, friteksttolking eller nye kliniske slutninger.
5. Separate diagrammer og verditabeller beholder enheter, nullhull og reelle nullverdier. Nattlig HRV og søvnens natten-til-dato bevares. Intervaller begrenses til 366 dager med sidenavigering; ukjent sluttdato merkes.
6. Synlige diagrammer oppdateres fra databasen ved fokus og hvert minutt. Siste vellykkede data og åpne verditabeller beholdes ved midlertidig oppdateringsfeil.

## Kontroll

- Enhets- og isolerte databasetester: faktordetaljer, eksplisitt bekreftelse, datoer, deterministisk rekkefølge, eierskap/RLS, kilder, enheter, nullhull og periodegrenser.
- Nettleser: batchlagring/avbryt/konflikt, fokus, preferansers posisjon, radioer og bevarte gamle verdier, diagrammer/tabeller/sider/oppdateringsfeil.
- Ekte lokal OTP/API/databasekontroll av målingsendepunktets tilgang og no-store-svar.
- Desktop/mobil, lyst/mørkt/system, tastatur og 200 prosent zoom.
- Lint, typecheck, hele enhets-/databasesuiten og produksjonsbygg. Faktisk resultat føres i den ignorerte koordinatorledgeren.

Implementert i eksisterende arbeidskopi. Ingen ny avhengighet, migrering eller omklassifisering av private helseopplysninger.
