---
version: alpha
name: LifeHint
description: Designreferanse for LifeHints private dagbok og helseoversikt.
colors:
  background: "#FAF7F9"
  foreground: "#241C2C"
  card: "#FFFFFF"
  card-foreground: "#241C2C"
  popover: "#FFFDFE"
  popover-foreground: "#241C2C"
  primary: "#6C3B83"
  primary-foreground: "#FAF6FF"
  secondary: "#F0EAF2"
  secondary-foreground: "#432445"
  muted: "#F3EEF3"
  muted-foreground: "#65596C"
  accent: "#F5E8F2"
  accent-foreground: "#432445"
  destructive: "#B13E3E"
  border: "#E7DFE9"
  input: "#98769D"
  ring: "#6C3B83"
  chart-1: "#4E57A8"
  chart-2: "#6E9AA9"
  chart-3: "#B59257"
  chart-4: "#647BB1"
  chart-5: "#8B739F"
  dark:
    background: "#181821"
    foreground: "#F0EAF4"
    card: "#221F2B"
    card-foreground: "#F0EAF4"
    popover: "#292433"
    popover-foreground: "#F0EAF4"
    primary: "#E0A0B9"
    primary-foreground: "#2E1F35"
    secondary: "#30283B"
    secondary-foreground: "#F0EAF4"
    muted: "#2B2534"
    muted-foreground: "#BFB7CA"
    accent: "#392943"
    accent-foreground: "#FAF6FF"
    destructive: "#ED9797"
    border: "#43384E"
    input: "#8A708F"
    ring: "#E0A0B9"
    chart-1: "#B8C2FF"
    chart-2: "#92BDCE"
    chart-3: "#D5B56E"
    chart-4: "#9BADE4"
    chart-5: "#C2A5D6"
  brand:
    peach: "#FFE0C2"
    copper: "#EFA58E"
    orchid: "#B65BA4"
    rose: "#E0A0B9"
    mauve: "#AA609C"
    plum: "#6C3B83"
    icon-background: "#2E1F35"
    wordmark-light: "#432445"
    wordmark-dark: "#FAF6FF"
typography:
  body:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 16px
    lineHeight: 1.55
  page-heading:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 2.25rem
    fontWeight: 600
    lineHeight: 1.18
    letterSpacing: -0.025em
  section-heading:
    fontFamily: Atkinson Hyperlegible Next
    fontSize: 1.2rem
    fontWeight: 650
    lineHeight: 1.35
rounded:
  sm: 8px
  md: 10px
  lg: 12px
  xl: 16px
spacing:
  card: 24px
  journal-gap: 28px
  mobile-content-inline: 18px
  desktop-content-inline: 46px
motion:
  overlay:
    duration: 200ms
    timingFunction: "cubic-bezier(.23,1,.32,1)"
  popover:
    duration: 150ms
    timingFunction: "cubic-bezier(.23,1,.32,1)"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    rounded: "{rounded.md}"
  button-primary-dark:
    backgroundColor: "{colors.dark.primary}"
    textColor: "{colors.dark.primary-foreground}"
    rounded: "{rounded.md}"
  card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card}"
  card-dark:
    backgroundColor: "{colors.dark.card}"
    textColor: "{colors.dark.card-foreground}"
    rounded: "{rounded.xl}"
    padding: "{spacing.card}"
---

# LifeHint

## Overview

LifeHint er en privat dagbok og oversikt over søvn, energi, aktivitet og helse. Grensesnittet skal gjøre det lett å registrere dagens opplysninger, finne tilbake til tidligere dager og tolke målinger i sammenheng. Gi dato, tidspunkt, måling og enhet visuell prioritet. Bruk korte forklaringer når kilde, dekning eller usikkerhet påvirker tolkningen. [Produktspesifikasjon](docs/product-spec.md)

**Fold Kobber** er LifeHints logo. Bruk symbolet sammen med det tegnede ordmerket i sidefeltet, mobilhodet og på innloggingen. Logoen vises i 34 px høyde i sidefelt og innlogging og 30 px i mobilhodet. Bruk det brettede symbolet på den mørke plommeflaten i favicon og installasjonsikoner. [Logokomponent](src/components/brand-logo.tsx) · [Appikon](public/icons/lifehint-fold.svg) · [Manifest](src/app/manifest.ts)

## Colors

Systemtema er standard. Brukeren kan også velge lys eller mørk visning. De vanlige temaverdiene i frontmatter speiler CSS-variablene for lys visning og `.dark`. Bruk semantiske varianter som `bg-background`, `text-foreground`, `bg-primary` og `ring-ring` i komponenter. [Temavariabler](src/app/globals.css) · [Temavalg](src/components/providers.tsx)

### Fold Kobber som aksentpalett

Kobber er appens varme merkevareaksent. Plomme og støvet rosa bærer primærhandlinger, aktiv navigasjon og valg. Bruk kobber og fersken til dag, en fremhevet observasjon og aktivt datapunkt. Natt beholder en kjølig blåfiolett tone. Frontmatter-verdiene under `colors.brand` dokumenterer logoens palett. `--accent` og `--accent-foreground` er temaverdier for interaksjon og navigasjon.

| Farge | Verdi | Bruk |
| --- | --- | --- |
| Fersken | `#FFE0C2` | Myk, varm bakgrunn for en liten fremheving i lyst tema. Bruk mørk plommetekst. |
| Kobber | `#EFA58E` | Førstevalg for en varm merkevaremarkør. Fungerer som markør på mørke kort og som liten flate med mørk plommetekst. |
| Orkidé | `#B65BA4` | Mellomtone i logo og illustrasjon. Bruk til grafiske detaljer med egen tekstetikett ved behov. |
| Støvet rosa | `#E0A0B9` | Sekundær, lys aksent for små flater eller detaljer. Passer sammen med mørk plomme. |
| Mauve | `#AA609C` | Dempet fiolettrosa til dekorative streker, detaljer og overganger. |
| Plomme | `#6C3B83` | Mørk aksentflate med lys tekst eller grafisk tyngde i en illustrasjon. |

Logoens forside går fra fersken via kobber til orkidé. Brettens andre flate går fra støvet rosa via mauve til plomme. Kanten bruker fersken med varierende opasitet. Ikonbakgrunnen er `#2E1F35`. Ordmerket bruker `#432445` i lyst tema og `#FAF6FF` i mørkt. Bruk temafargene på tekstbærende gradienter, og kontroller kontrasten mot begge endepunktene. [Farger i appikonet](public/icons/lifehint-fold.svg) · [Ordmerkefarger i CSS](src/app/globals.css)

For vanlig tekst, kontroller minst 4,5:1 mot den faktiske bakgrunnen. Beregnet kontrast er 10,59:1 med mørk plommetekst `#432445` på fersken, 6,62:1 på kobber og 6,28:1 på støvet rosa. Lys ordmerkefarge `#FAF6FF` på plomme gir 7,60:1. Bruk egne semantiske farger for feil, varsler, kliniske tilstander og diagramserier. Gi hver status og serie en tekstetikett eller annen synlig markering i tillegg til fargen. [WCAG 2.2 om minimumskontrast](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)

| Bruk | Lys | Mørk |
| --- | --- | --- |
| Hovedhandling | `#82426E` → `#6C3B83` | `#F5C0A6` → `#E0A0B9` |
| Dag, ikon og aktivt datapunkt | `#965248` | `#EFA58E` |
| Natt, ikon | `#565C97` | `#A9AFE7` |
| Fremhevet observasjon, flate | `#FFF0E6` | `#342638` |

## Typography

Bruk den lokalt innlastede, variable Atkinson Hyperlegible Next med Arial og sans-serif som reserve. Brødtekst har 16 px grunnstørrelse og linjehøyde 1,55. Vanlige sidetitler bruker vekt 600 og 2,25 rem, redusert til 2 rem ved 640 px og smalere. Innsikt har en flytende tittelstørrelse fra 2 til 3 rem. Bruk mindre størrelser til sekundær metadata, kilde og enhet, med lesbar kontrast. Hold ordmerket som vektorkonturer. [Fontinnlasting](src/app/layout.tsx) · [Typografi i CSS](src/app/globals.css)

## Layout

- Fra 1024 px bruker appen fast sidefelt. Under 1024 px bruker den mobilhode og bunnenavigasjon med hensyn til telefonens sikre marger. I dag, Dagbok, Innsikt, Trening og Helse beholder samme rekkefølge. Innstillinger ligger i sidefeltet eller mobilhodet.
- Hovedinnholdet har maksbredde 1260 px på brede skjermer. Dag- og nattregistrering vises i to kolonner fra 1280 px og stables under dette. Bevar leserekkefølgen og gi lange norske etiketter plass til å brytes.
- Skjema i delte dialoger ligger i et bunnpanel under 640 px og som sentrert dialog fra 640 px. Samme skjema, fokus og data følger med over brekkpunktet. Bruk gradienter som skiller flater og nivåer, også når kortene stables. [Appskall](src/components/app-shell.tsx) · [Layout i CSS](src/app/globals.css) · [Dialogens mobilstil](src/components/ui/dialog.module.css)

## Elevation & Depth

Sidebakgrunnen har et svakt, varmt lysfelt øverst. Sidefelt, mobilhode og bunnenavigasjon bruker en tonet gradient. Bruk en svak diagonal gradient og en kort, myk skygge til vanlige kort. Dialoger og flytende flater får dypere skygge. Hovedknappen bruker en tydelig overgang fra fiolettrosa til plomme i lyst tema og fra fersken til støvet rosa i mørkt tema. Dag, natt og fremhevet observasjon går fra hver sin kontekstfarge inn i kortflaten. [Kortkomponent](src/components/ui/card.tsx) · [Dialogkomponent](src/components/ui/dialog.tsx)

## Shapes

Basisradius er 12 px. Bruk 10 px i standardknapper og 16 px i standardkort ved standard rotstørrelse. Bruk kapsler til kompakte merker. Bevar Fold-symbolets proporsjoner når det skaleres. [Radiusvariabler](src/app/globals.css) · [Knappekomponent](src/components/ui/button.tsx) · [Merkekomponent](src/components/ui/badge.tsx)

## Motion & Micro-interaction

Hold overganger korte og knyttet til handlingen. Delte dialoger bruker normalt rundt 200 ms, mens små flytende flater bruker rundt 150 ms. Seksjonslenker, som «Natt» og «Dag», bruker myk rulling når vanlig bevegelse er valgt. «Hopp til innhold» og valg med redusert bevegelse går direkte til målet. Bevar synlig fokus og nettleserens oppførsel for lenkemål. [Bevegelsesregler i CSS](src/app/globals.css) · [Natt- og daglenker](src/components/daily-date-navigation.tsx)

## Voice & Content Strategy

Skriv rolig og konkret på norsk bokmål. Bruk handlingsnavn som «Lagre», «Avbryt» og «Prøv igjen». Bruk norsk dato- og tallformat, og vis enhet og kilde når de trengs. Skilj mellom tidspunktet noe skjedde, datoen natten hører til og når data ble hentet. Vis «Ikke tilgjengelig» eller tilsvarende ved manglende data. Beskriv det som kan observeres og merk mulige sammenhenger og utilstrekkelig dekning. Kliniske opplysninger skal vises med kjent kilde og eventuell usikkerhet. [Produktspesifikasjon](docs/product-spec.md) · [Felles tekster og formatering](src/components/common.tsx)

## Components

- Bruk først de lokale shadcn/ui-primitivene og Lucide-ikonene. Bruk synlig etikett på skjema og tilgjengelig navn på ikonknapper. Bevar fokus, tastaturnavigasjon og lenken «Hopp til innhold». [Komponentoppsett](components.json) · [UI-komponenter](src/components/ui)
- Bruk `--primary` på ikonet for aktivt menypunkt og dempet farge på øvrige menyikoner. Bruk `--night-accent` for natt og søvn, og `--day-accent` for dag og energi. Bevar egne farger for status og varsler. [Meny](src/components/app-shell.tsx) · [Journalvurdering](src/components/journal-rating.tsx)
- Vis søvn og energi som fem navngitte valg, med henholdsvis måne og batteri ved spørsmålet. Lagre valget som `1–5` i samme rekkefølge. Ubesvarte vurderinger står uten markering og lagres som `null`. Et nytt trykk på det valgte svaret fjerner vurderingen. [Journalvurdering](src/components/journal-rating.tsx)
- Bruk `PageHeading` til sideoverskrift og `Panel` til navngitte seksjoner. Vis kildemerker der målinger blandes. Gjenbruk `Loading`, `ErrorState` og `EmptyState` til relevante tilstander, og vis vedvarende feil ved handlingen som feilet. [Felles komponenter](src/components/common.tsx)
- For journalen, gjengi dag og natt med egne overskrifter og tilhørende kontekst. Vis enheter, manglende målinger og forskjellen mellom egenregistrering og import i målevisninger. I Dagbok markerer kobber den aktive datoen med ring og stiplet hjelpelinje. Kurvene har egne seriefarger og linjemønstre. Bruk syntetiske eksempler i designfiler og skjermbilder som skal deles. [I dag](src/app/(app)/today/page.tsx) · [Produktspesifikasjon](docs/product-spec.md)
