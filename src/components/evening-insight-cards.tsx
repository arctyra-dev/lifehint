import Link from "next/link";
import { BatteryMedium, Moon, Wine } from "lucide-react";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import type { EveningComparison, EveningInsights } from "@/domain/evening-insights";
import { formatDate } from "@/hooks/use-resource";

const number = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

function duration(seconds: number) {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours === 0 ? `${minutes} min` : `${hours} t ${minutes % 60} min`;
}

function clockTime(minute: number) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(Math.floor(minute / 60))}.${pad(minute % 60)}`;
}

function DateLinks({ dates }: { dates: string[] }) {
  return <ul className="flex flex-wrap gap-x-3 gap-y-1">
    {dates.map(date => <li key={date}><Link className="underline underline-offset-4" href={`/history/${date}`} prefetch={false}>{formatDate(date, false)}</Link></li>)}
  </ul>;
}

type ComparisonProps = {
  title: string;
  comparison: EveningComparison;
  labels: [string, string];
  format: (value: number) => string;
  formatDifference?: (value: number) => string;
  dateNote?: string;
};

function Comparison({ title, comparison, labels, format, formatDifference = format, dateNote }: ComparisonProps) {
  const { earlier, later, pattern } = comparison;
  const difference = later.median - earlier.median;
  return <div className="grid gap-2">
    <h4 className="font-semibold">{title}</h4>
    <dl className="grid grid-cols-2 gap-3 text-sm">
      {[earlier, later].map((group, index) => <div key={labels[index]}>
        <dt className="text-muted-foreground">{labels[index]}</dt>
        <dd className="font-semibold tabular-nums">{format(group.median)}</dd>
        <dd className="text-muted-foreground">{group.count} {group.count === 1 ? "natt" : "netter"}</dd>
      </div>)}
    </dl>
    <p className="text-sm text-muted-foreground">{pattern
      ? `Medianen var ${formatDifference(Math.abs(difference))} ${difference < 0 ? "lavere" : "høyere"} i gruppen «${labels[1]}». Forskjellen holdt seg da vi tok ut én uke om gangen.`
      : "Ingen tydelig, stabil forskjell mellom gruppene i denne perioden."}</p>
    <details className="text-sm">
      <summary className="cursor-pointer font-medium">Se datoene for {title.toLocaleLowerCase("nb-NO")}</summary>
      <div className="mt-2 grid gap-2">
        {dateNote && <p className="text-muted-foreground">{dateNote}</p>}
        <p>{labels[0]}</p><DateLinks dates={earlier.dates} />
        <p>{labels[1]}</p><DateLinks dates={later.dates} />
      </div>
    </details>
  </div>;
}

export function EveningInsightCards({ data }: { data: EveningInsights }) {
  const { bedtime, form, alcohol } = data;
  const bedtimeLabels: [string, string] = ["Sovnet tidligere", "Sovnet senere"];
  const alcoholLabels: [string, string] = ["Registrert nei", "Registrert ja"];
  const alcoholDateNote = "Datoene viser natten og dagen etter. Bruk forrige dato i Dagbok for å se alkoholregistreringen.";
  const energyDifference = (value: number) => `${number.format(value)} poeng`;
  const requirement = `Sammenligningen trenger minst ${data.minimumPairs} netter totalt og ${data.minimumPerGroup} i hver gruppe.`;
  return <section aria-labelledby="evening-insights-heading" className="grid gap-3">
    <div>
      <h2 id="evening-insights-heading" className="font-semibold">Fra kveld til neste dag</h2>
      <p className="text-sm text-muted-foreground">{formatDate(data.from, false)}–{formatDate(data.through, false)} · Garmin og dagboken din</p>
    </div>
    <div className="grid min-w-0 items-start gap-3 lg:grid-cols-3">
      <Card className="gap-4">
        <CardHeader>
          <Moon aria-hidden="true" className="size-5 text-muted-foreground" />
          <h3 className="font-semibold">Sovnetid og nattens målinger</h3>
          <p className="text-sm text-muted-foreground">{bedtime.referenceMinute === null
            ? `Du har ${bedtime.timedNights} Garmin-netter med sovnetid i perioden.`
            : `Typisk sovnetid var kl. ${clockTime(bedtime.referenceMinute)}. Vi sammenligner netter som startet minst 30 minutter på hver side.`}</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          {bedtime.sleep && <Comparison title="Søvnlengde" comparison={bedtime.sleep} labels={bedtimeLabels} format={duration} />}
          {bedtime.hrv && <Comparison title="Nattlig HRV" comparison={bedtime.hrv} labels={bedtimeLabels} format={value => `${number.format(value)} ms`} />}
          {bedtime.sleep || bedtime.hrv
            ? <p className="text-sm text-muted-foreground">Ukedag, oppvåkningstid og andre forhold kan bidra til forskjellene.</p>
            : <p className="text-sm text-muted-foreground">{requirement}</p>}
        </CardContent>
      </Card>
      <Card className="gap-4">
        <CardHeader>
          <BatteryMedium aria-hidden="true" className="size-5 text-muted-foreground" />
          <h3 className="font-semibold">Natten og energien dagen etter</h3>
          <p className="text-sm text-muted-foreground">{form.sleepPairs} dager med både Garmin-søvn og egenvurdert energi.</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          {form.sleep && form.sleepReference !== null ? <>
            <p className="text-sm text-muted-foreground">Vi sammenligner netter minst 30 minutter kortere eller lengre enn medianen på {duration(form.sleepReference)}.</p>
            <Comparison title="Energi dagen etter" comparison={form.sleep} labels={["Kortere netter", "Lengre netter"]} format={value => `${number.format(value)} av 5`} formatDifference={energyDifference} />
          </> : <p className="text-sm text-muted-foreground">{requirement}</p>}
          <p className="text-sm text-muted-foreground">{form.hrvPairs} dager med både nattlig HRV og energi. {form.qualityPairs} med egenvurdert nattkvalitet og energi.</p>
          {form.recentDates.length > 0 && <details className="text-sm"><summary className="cursor-pointer font-medium">Se de siste registrerte parene</summary><div className="mt-2"><DateLinks dates={form.recentDates} /></div></details>}
          <Link className="text-sm font-medium underline underline-offset-4" href="/today">Registrer dagens energi</Link>
        </CardContent>
      </Card>
      <Card className="gap-4">
        <CardHeader>
          <Wine aria-hidden="true" className="size-5 text-muted-foreground" />
          <h3 className="font-semibold">Alkohol, natt og neste dag</h3>
          <p className="text-sm text-muted-foreground">Sammenligner dagsregistreringen om alkohol med natten etter og energien neste dag.</p>
        </CardHeader>
        <CardContent className="grid gap-4">
          {alcohol.hrv
            ? <Comparison title="Nattlig HRV" comparison={alcohol.hrv} labels={alcoholLabels} format={value => `${number.format(value)} ms`} dateNote={alcoholDateNote} />
            : <p className="text-sm text-muted-foreground">{alcohol.withHrv} ja og {alcohol.withoutHrv} nei med nattlig HRV. {requirement}</p>}
          {alcohol.energy
            ? <Comparison title="Energi dagen etter" comparison={alcohol.energy} labels={alcoholLabels} format={value => `${number.format(value)} av 5`} formatDifference={energyDifference} dateNote={alcoholDateNote} />
            : <p className="text-sm text-muted-foreground">{alcohol.withFullChain} ja og {alcohol.withoutFullChain} nei har både nattlig HRV og energi dagen etter.</p>}
          <p className="text-sm text-muted-foreground">Ubesvarte dager regnes som ukjent.</p>
        </CardContent>
      </Card>
    </div>
  </section>;
}
