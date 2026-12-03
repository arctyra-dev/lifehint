# Neste forbedringspass: enklere registrering og redigerbar helseprofil

Status: forslag basert på brukerens gjennomgang 24. oktober 2026. Dette dokumentet beskriver neste pass; det gir ikke inntrykk av at endringene allerede er utført.

## Utgangspunkt

Forrige pass samlet natt og dag på I dag og i dagboken, med uavhengig lagring, kompakte felt, Mapbox, standardsted, opphold og historisk tidssonekontekst. Dette videreføres. Neste pass rydder i faktorer, plassering av stedskontrollen, teksttolking og hele helseprofilen.

## Registrering

- Natt kommer alltid før dag. Natt har måne og kjølig bakgrunn; dag har sol og varmere bakgrunn. Begge kan registreres og lagres uavhengig på I dag og historiske datoer.
- Faktorforslag deles etter perioden opplysningen gjelder. Dag omfatter blant annet alkohol, koffein, måltider, trening, dagshvile, stress og sosial aktivitet. Natt omfatter blant annet oppvåkninger, toalettbesøk og lys, lyd eller temperatur på soverommet. Forslag er en hjelp, ikke et forbud mot å registrere noe uvanlig på et annet tidspunkt.
- Alkohol på kvelden registreres på den aktuelle dagen. Det kopieres ikke til natten. Natten til dato D kan ved senere analyse knyttes til dagen D−1. Denne endringen skal ikke introdusere nye årsakspåstander eller omskrive gamle analyser.
- Gamle faktorkoder, historiske verdier og egendefinerte faktorer beholdes. Manglende svar er fortsatt ubesvart, ikke nei. Sykdomssymptomer forblir separate fra påvirkningsfaktorer.
- Sted vises som én klikkbar badge til høyre for periodens overskrift. Den viser valgt sted, eventuelt «Velg sted». Ingen egen Sted-seksjon eller synlige hovedknapper for å legge til sted/opphold. Dialogen bak badgen gir valg av sted og eksplisitt «Sted ikke oppgitt». Nytt sted og opphold med tidsrom finnes som sekundære handlinger inne i dialogen.
- Stedsreglene fra forrige pass gjelder fortsatt: lagret valg først, også eksplisitt ukjent; for nye registreringer entydig bekreftet opphold før standardsted; motstridende opphold krever valg. Å åpne en dato skriver ingen stedsdata. Dato flyttes ikke ved stedsbytte.
- «Beskriv natten» / «Beskriv dagen» er hovedinngangen når teksttolking er tilgjengelig. «Fyll ut med KI» lager forslag til vurdering, faktorer og sykdomssymptomer i den samme registreringen. Ingen ekstra seksjon «Skriv med egne ord» med et konkurrerende skjema.
- «Kort notat» er et separat, valgfritt felt for noe spesielt ved denne datoen. Det lagres som fritekst og oppretter ikke automatisk gjenbrukbare faktorer, symptomer eller profilopplysninger. Beskrivelsen som sendes til KI er ikke automatisk det samme som notatet.
- Samtykke og valget om automatisk lagring respekteres. Uklare opplysninger krever avklaring. Medisiner, diagnoser og prøvesvar krever eksplisitt kontroll i helseprofilen. KI overskriver aldri manuelle endringer i et åpent utkast uten avklaring. Kvittering, angre og konfliktkontroll beholdes.
- Uten samtykke, tilkobling eller ved feil er manuell registrering fullt brukbar. Tekst sendes bare ved en uttrykkelig handling. Taleopptak og live transkripsjon er fortsatt utsatt.

## Helseprofil

Helse-siden blir en redigerbar kilde til opplysninger om brukeren, som kan inngå i senere analyse. Overskriften blir «Helseprofil». Import er historisk opphav, ikke en egen brukerfunksjon eller hovedkategori. Kilde, originaldata og endringshistorikk er tilgjengelige i detaljer.

| Fane | Innhold og seksjoner |
| --- | --- |
| Tilstander | Registrerte tilstander, allergier og begrensninger. Ingen automatisk diagnose fra et prøvesvar. |
| Medisiner og tilskudd | Separate seksjoner «Medisiner» og «Kosttilskudd». Inntakstid, dose og hyppighet hører til oppføringen. |
| Prøvesvar | Undersøkelser og prøver, også allergiprøver; kjente verdier, enheter, operatorer og datoer bevares. |
| Mål | Eksisterende mål, med mulighet for å legge til og endre. |
| Preferanser | Separate seksjoner «Matpreferanser» og «Treningspreferanser». |

- Brukeren kan legge til og redigere opplysninger i alle fem faner. Skjemaene tilpasses typen. Ukjent dose, enhet eller dato skal kunne forbli ukjent.
- Eksisterende sykdoms-/skadehendelser beholdes som daterte hendelser. Varig profilinformasjon og en tidsavgrenset hendelse skal ikke automatisk dupliseres.
- Hele dagens profil gjennomgås etter innhold. En allergiprøve flyttes til Prøvesvar; en faktisk oppgitt allergi kan bli i Tilstander. Det utledes ingen ny tilstand fra en test.
- Arkiv-fanen fjernes etter gjennomgang. Nyttige opplysninger får riktig plassering; treningsopplegg blir ikke automatisk treningspreferanser eller utførte aktiviteter. Tvetydige oppføringer vises midlertidig under «Opplysninger til gjennomgang» i helseprofilen, slik at de ikke forsvinner når fanen fjernes. Dette er en avklaringskø, ikke et nytt permanent arkiv.
- Faktisk gjennomgang av private opplysninger skjer i en egen, ignorert rapport, med forslag før flytting. Planen bygger på brukerens observasjoner og kodegjennomgang, ikke en fullført kontroll av innholdet i den private profilen.
- Historiske importer beholdes som engangsverktøy og kildespor. Ingen ny importflyt eller automatisk import for andre brukere innføres. Ny kjøring av et gammelt importverktøy skal ikke overskrive senere manuelle rettelser.
- Senere analyse får et tydelig, datert og versjonert datagrunnlag. Dette passet innfører ikke en ny klinisk analysemodell eller automatisk sending av hele helseprofilen til KI.

## Felles krav

Norsk bokmål, eksisterende shadcn-primitiver, tastaturstøtte, mobil/desktop og lyst/mørkt/systemtema. Bevar ulagrede endringer, kildedata, historikk, eierskap, RLS og tidssonekontekst. Ingen persondata eller hemmeligheter i offentlige dokumenter, logger, nettleserlagring eller offline-cache. Migreringer opprettes med installert Supabase CLI, testes i isolert LifeHint-testdatabase og kjøres uten nullstilling. Koordinatoren eier migreringer, delte kontrakter og fremdriftsledger.
