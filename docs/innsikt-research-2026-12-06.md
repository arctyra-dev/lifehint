# Forskningsrapport for Innsikt i LifeHint

6. desember 2026

## Anbefaling

Gjør Innsikt til stedet der du får svar på tre spørsmål. **Hva har endret seg de siste dagene? Hva pleier å henge sammen i min egen dagbok? Hva skjedde rundt en periode jeg har registrert?** La Dagbok vise de løpende kurvene og gi hvert innsiktskort en lenke til de relevante dagene.

Start med nattens søvn og neste dags energi, alkohol og nattlig HRV, og tidspunkt for krevende økter og søvnen etterpå. Vis vedvarende måleendringer som et nøkternt kort med mulighet for å registrere dagsform. Bruk tidligere symptomperioder til en historisk gjennomgang. Dagens produktspesifikasjon utelukker sykdomsprediksjon, og forskningen gir svakt grunnlag for å tolke et avvik som en kommende sykdomsperiode hos én person.

## Dagens funksjon

Innsikt viser en datert liste for de siste 90 dagene med detaljer, eldre versjoner og manuell ny beregning. Beregningen har to hoveddeler. Måleverdier sammenlignes enkeltvis med medianen i de foregående 42 dagene, med minst 21 gyldige målinger. Kontekstberegningen sammenligner blant annet eksplisitt ja og nei for dagsfaktorer mot energi samme dag og søvnlengde natten etter. Den krever minst 21 parede dager og minst sju i hver gruppe. Symptom- og hendelseskontekst gir i hovedsak tellinger. Motoren har allerede støtte for kildesporing, versjoner og ny beregning ved etterregistrering.

Dette gir et godt utgangspunkt for å beholde datagrunnlaget og endre hva som rangeres øverst. For eksempel kan en faktor registrert om kvelden bli koblet til energi som ble oppgitt tidligere samme dag. Sammenhengen kvelden → natten → neste dags energi må få en egen tidsregel. [Innsikt-siden](<../src/app/(app)/insights/page.tsx>) · [analysis.ts](../src/domain/analysis.ts) · [context-analysis.ts](../src/domain/context-analysis.ts)

## Forskningsgrunnlaget

| Spørsmål | Hva studiene viser | Konsekvens for LifeHint |
| --- | --- | --- |
| Alkohol og natten etter | Et kontrollert laboratorieforsøk fant høyere nattpuls og lavere nattlig HRV etter alkohol før leggetid, særlig ved høyere dose. En observasjonsstudie med 4 098 deltakere fant tilsvarende endringer de første timene av søvnen. | Prioriter nattlig HRV. Undersøk neste dags energi som et eget personlig utfall. [de Zambotti mfl.](https://pmc.ncbi.nlm.nih.gov/articles/PMC7819834/) · [Pietilä mfl.](https://mental.jmir.org/2018/1/e23/) |
| Intensiv trening og søvn | En observasjonsstudie med 14 689 fysisk aktive WHOOP-brukere fant at kombinasjonen av høy belastning og trening sent i forhold til vanlig sovnetid hang sammen med kortere søvn, lavere HRV og høyere nattlig hvilepuls. | Sammenlign krevende økter som avsluttes tidlig og sent, helst innen lignende økttyper og belastning. Bruk personens vanlige sovnetid som referanse i hovedanalysen. [Leota mfl.](https://www.nature.com/articles/s41467-025-58271-x.pdf) |
| Søvn og egenopplevd energi | En dagbokstudie fant en sammenheng mellom søvnlengde og søvnkvalitet og tretthet dagen etter. En studie blant eldre fant ingen tydelig sammenheng med søvnlengde eller søvntilfredshet. | Test sammenhengen i egen dagbok. Bruk søvnlengde og egenvurdert nattkvalitet hver for seg, og energiskalaen 1–5 som brukerens egen vurdering av formen. [Dagbokstudie av omsorgsarbeidere](https://academic.oup.com/gerontologist/article/59/6/1065/5292358) · [Dagbokstudie blant eldre](https://pmc.ncbi.nlm.nih.gov/articles/PMC10704841/) |
| Flere dager med måleavvik | En prospektiv Fitbit-studie fant at 4–10 prosent av positive varsler traff infeksjonsutfallet de undersøkte, avhengig av utfallsdefinisjon. 23 prosent av varslene ble ikke fulgt opp med test og ble regnet som negative i beregningen. Trening, lite søvn, stress og alkohol kunne også gi utslag. | Vis hvilke målinger som endret seg, hvor lenge og hva som er registrert rundt dem. Tallene gjelder studiegruppen og kan ikke overføres til risiko for en LifeHint-bruker. [Esmaeilpour mfl.](https://formative.jmir.org/2024/1/e53716/) · [Alavi mfl.](https://www.nature.com/articles/s41591-021-01593-2) |

Søvnstadier fra håndleddsenheter hadde ujevn treffsikkerhet i en sammenligning med polysomnografi. Jeg ville prioritert søvnlengde, søvntidspunkt og egenvurdert nattkvalitet. Garmins stressmåling bygger på HRV. Stress, Body Battery og nattlig HRV gir derfor overlappende informasjon og bør få begrenset samlet vekt. [Chinoy mfl.](https://pubmed.ncbi.nlm.nih.gov/33378539/) · [Garmin om HRV](https://support.garmin.com/en-US/?faq=04pnPSBTYSAYL9FylZoUl5)

## Slik kan fanen fungere

Eksemplene under er oppdiktede.

| Del av Innsikt | Eksempel på kort | Når kortet vises |
| --- | --- | --- |
| **Form de siste dagene** | «De siste tre nettene har HRV vært lavere enn vanlig. Hvilepulsen var høyere to av dagene. Du registrerte en hard økt før den første natten.» **Se dagene** eller **Registrer dagsform**. | Når målingene har tilstrekkelig dekning og avviket varer over flere netter. Ordlyden beskriver observasjonen og eventuell kjent kontekst. |
| **Mønstre hos deg** | «Nattlig HRV var typisk 6 ms lavere etter kvelder med registrert alkohol. Vi sammenlignet 12 kvelder med alkohol og 24 uten. De fleste alkoholkveldene var i helgene.» **Se sammenligningen**. | Når begge grupper er store nok, datoene er sammenlignbare og utslaget holder seg over flere uker. Vis energiforskjellen separat hvis datagrunnlaget holder. |
| **Tidligere perioder** | «I dagene før symptomperioden du registrerte, lå HRV under ditt vanlige nivå. Samme type avvik forekom også i andre målte perioder.» **Åpne tidslinjen**. | Inne i en valgt historisk periode, med registrert symptomstart og målte dager før, under og etter. |

Øverst ville jeg vist siste registrerte energi med dato, sammen med maksimalt ett aktuelt målekort. Ved manglende energi kan brukeren registrere den direkte. De sterkeste personlige mønstrene får fast plass under. Detaljvisningen viser tidsperiode, gruppestørrelser, typiske verdier, spredning, manglende registreringer og lenker til datoene. Hvis en sammenligning mangler grunnlag, bør brukeren kunne se konkret hva som mangler, for eksempel flere kvelder med et eksplisitt svar om alkohol.

## Hvordan beregne innsikten

1. **Koble faktisk rekkefølge.** Kveld 5. desember → natt til 6. desember → energi 6. desember. Bruk tid og lokal tidssone der de finnes, spesielt når en økt slutter etter midnatt. Dato alene kan brukes til brede dag/natt-par der betydningen er kjent. Påstander om «rett før søvn» krever tilstrekkelig presise tider. For treningskortet kan faktisk sovnetid vises i detaljene. Vanlig sovnetid beregnet fra tidligere netter gir en referanse som treningsøkten selv ikke kan forskyve.
2. **Sammenlign like målinger og kjente svar.** Skill Garmin nattlig HRV fra Garmin ukeverdi og den uavklarte rullerende HRV-verdien i arket. Håndter enhets- og kildebytter eksplisitt. For alkohol betyr blankt «ukjent». Bruk eksplisitt ja/nei i første analyse, og inkluder mengde og klokkeslett der de er registrert. Klassifiser belastning etter tilgjengelige treningsdata og økttype. En styrkeøkt med lite pulsdata bør ikke automatisk klassifiseres som lett.
3. **Sammenlign innen samme person.** Bruk et startvindu på opptil 90 dager for vanemønstre. Vis gruppemedianer, forskjellen i naturlig enhet, antall dager og spredning. Sammenlign lignende hverdager og helger. Sjekk om resultatet holder når uker med mye alkohol, trening eller registrerte symptomer tas ut én om gangen, og om mønsteret finnes igjen i nyere data. Hvis nesten alle relevante dager faller i én uke eller det mangler en sammenlignbar gruppe, vis svak dekning i detaljene. Dagens 21 parede dager og 7 per gruppe kan være et første filter, med egne og strengere krav for et fremhevet kort. Test få, forhåndsdefinerte hypoteser og utfall for å unngå å velge tilfeldige utslag blant mange kombinasjoner.
4. **Sammenlign de siste nettene med en tidligere referanse.** Bruk 42 dager og minst 21 sammenlignbare målinger per serie som utgangspunkt. Avslutt referansevinduet før de nettene som vurderes. Bruk median og typisk variasjon, med en minste praktisk forskjell så et nesten flatt referansevindu ikke gjør små utslag store. Prøv i bakgrunnen en regel med avvik på minst to av de siste tre nettene, med nattlig HRV og hvilepuls vurdert sammen der de er tilgjengelige og sammenlignbare. Oppgi status for datadekning. Samle vedvarende avvik på ett kort og oppdater samme kort når det fortsetter. Sjekk om alkohol, uvanlig trening eller kort søvn var registrert, og vis dem som kontekst.
5. **Les historiske hendelser med sammenligningsgrunnlag.** Legg registrerte symptomperioder på en tidslinje sammen med målingene og se på dagene før, under og etter. Sammenlign også med andre perioder med god måledekning. Vis hvor ofte det samme avviket dukket opp uten en tilsvarende symptomregistrering, og hvor ofte symptomperioder hadde få målinger eller intet synlig avvik. Registrert symptomstart er brukerens opplysning. Manglende symptomlogg betyr ukjent.

Valgene om 90 dager og to av tre netter er foreslåtte startverdier for utprøving. De har ingen klinisk betydning. Beregningene bør være deterministiske i den eksisterende serverarbeideren, med forklaringer fra faste norske maler. Lagre regelversjon, periode, kilder, datadekning og hva LifeHint visste da kortet ble laget. Ved sen Garmin-synk eller journalendring skal relevante kort beregnes på nytt med historiske versjoner intakte. Avhengighetsvinduet må dekke både det nye 90-dagersvinduet og forskyvningen mellom dag og natt. Bruk egne regler per korttype slik at en korttidsendring ikke krever full omberegning av alle historiske dager.

## Rekkefølge og verifisering

1. **Mål datadekning lokalt.** Tell sammenlignbare dager per hypotese og hvor mange med eksplisitt ja/nei, tidfestet økt, fullført natt og registrert energi. Tell overlapp med helg og andre relevante faktorer. Bruk dette til å velge hvilke kort som faktisk kan vises først.
2. **Lever mønsterkort.** Begynn med de tre hypotesene over, og behold bare de som har dekning. Test datoparing ved midnatt og sommertid, ukjent mot eksplisitt nei, målinger fra ulike kilder, og endringer og angre i Dagbok. Hvert tall på et kort skal kunne gjenskapes fra de viste dagene.
3. **Kjør endringskort uten synlig varsel først.** Gå kronologisk gjennom kjente data og kjør deretter regelen i bakgrunnen på nye data. Bruk kun målinger og registreringer som var tilgjengelige på kjøretidspunktet. Evaluer kort per 30 målte dager, hvor mange kort som gjentar samme periode, forsinkelse fra Garmin, og om kortene ga brukeren relevant informasjon. Bruk helst nyere, urørte tidsvinduer til å sjekke reglene når de er valgt. Vis de første kortene i appen etter gjennomgangen.
4. **Legg til hendelsestidslinjen når det finnes perioder å beskrive.** Sjekk at detaljer skiller tidspunktet for symptomstart fra tidspunktet symptomene ble registrert. Se på alle sammenlignbare perioder, også dem som ikke passer mønsteret.

Dette er en målrettet litteratur- og kodegjennomgang. Egne målinger og privat dagbok ble ikke analysert. Det gjenstår derfor å finne ut hvilke hypoteser som har dekning, hvor stabile mønstrene er, og hvor ofte et endringskort faktisk ville dukket opp.
