"use client";

import Link from "next/link";
import { Activity, BatteryMedium, CloudSun, Heart, MapPin, Moon, Sparkles } from "lucide-react";
import { Line, LineChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { EmptyState, Panel, Source, duration, timeLabel } from "@/components/common";
import type { Activity as ActivityRecord, DayView, Insight, Metric, MoonView, SleepSession, WeatherView } from "@/contracts";
import { formatDate } from "@/hooks/use-resource";

const categoryLabel = { observation: "Observasjon", possible_relationship: "Mulig sammenheng", insufficient_data: "For lite grunnlag" };
export function InsightView({ insight }: { insight: Insight }) { return <div className="stack"><div className="wrap"><Badge variant="secondary"><Sparkles data-icon="inline-start"/>{categoryLabel[insight.category]}</Badge>{insight.aiGenerated && <Badge variant="outline">Forklart med KI</Badge>}{insight.superseded && <Badge variant="outline">Tidligere versjon</Badge>}</div><div><h3 className="section-label">{insight.title}</h3><p className="prose-note">{insight.text}</p></div><Dialog><DialogTrigger asChild><Button variant="outline" size="sm">Se grunnlaget · {Math.round(insight.coverage * (insight.coverage <= 1 ? 100 : 1))} % dekning</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Grunnlaget for vurderingen</DialogTitle></DialogHeader><p className="subtle">Beregnet {timeLabel(insight.generatedAt)} · versjon {insight.version}. Grunnlaget viser opplysningene som var tilgjengelige da vurderingen ble beregnet.</p>{insight.metrics.map((metric, i) => <div key={`${metric.code}-${i}`} className="data-row"><span>{metric.label}<br/><small>{metric.date}</small></span><span>{metric.value ?? "Mangler"} {metric.unit}</span></div>)}<div className="wrap">{insight.sourceRefs.map((source, i) => <Source key={i} source={source}/>)}</div></DialogContent></Dialog></div>; }

export function MetricCards({ metrics }: { metrics: Metric[] }) {
  const desired = [{ codes: ["sleep_duration", "sleep", "sleep_duration_hours"], label: "Søvn", icon: Moon }, { codes: ["hrv", "overnight_hrv", "hrv_overnight"], label: "HRV om natten", icon: Activity }, { codes: ["resting_heart_rate", "resting_hr", "rhr"], label: "Hvilepuls", icon: Heart }, { codes: ["body_battery_wake", "body_battery_morning", "body_battery_current", "body_battery", "body_battery_high", "body_battery_max"], label: "Body Battery", icon: BatteryMedium }];
  return <div className="metric-grid">{desired.map(({ codes, label, icon: Icon }) => { const metric = metrics.find((m) => codes.includes(m.code)); return <Card key={label}><CardHeader><div className="row"><CardTitle className="text-sm">{label}</CardTitle><Icon className="metric-icon" aria-hidden="true"/></div></CardHeader><CardContent><div className="metric-value">{metric?.value !== null && metric?.value !== undefined ? metric.code === "sleep_duration" && metric.unit === "s" ? duration(metric.value) : metric.value.toLocaleString("nb-NO", { maximumFractionDigits: 1 }) : "—"}<span className="metric-unit">{metric?.code === "sleep_duration" && metric.unit === "s" ? "" : metric?.unit}</span></div><div className="metric-meta">{metric ? <Source source={metric.source}/> : "Ingen måling"}{metric?.date && <span>{formatDate(metric.date, false)}</span>}</div>{metric?.quality && <p className="subtle mt-2">{metric.quality}</p>}</CardContent></Card>; })}</div>;
}
export function SleepView({ sleep }: { sleep: SleepSession | null }) { if (!sleep) return <EmptyState title="Ingen søvndata">Søvnmålinger vises her når de er hentet fra Garmin eller importert. Du kan legge inn din egen opplevelse av natten under Registrer.</EmptyState>; return <div className="stack"><div className="row"><div><p className="metric-value">{duration(sleep.durationSeconds)}</p><p className="subtle">Natten til {formatDate(sleep.nightDate, false)}</p></div><Source source={sleep.source}/></div><div className="data-row"><span>Søvnscore</span><strong>{sleep.score ?? "Mangler"}</strong></div>{[["Dyp søvn", sleep.deepSeconds], ["Lett søvn", sleep.lightSeconds], ["REM", sleep.remSeconds], ["Våken", sleep.awakeSeconds]].map(([label, seconds]) => typeof seconds === "number" && <div key={String(label)} className="row"><span className="subtle">{label}</span><span>{duration(seconds)}</span></div>)}</div>; }
const moonPhaseLabel: Record<MoonView["phase"], string> = {
  new: "Nymåne", waxing_crescent: "Voksende månesigd", first_quarter: "Første kvarter", waxing_gibbous: "Voksende måne",
  full: "Fullmåne", waning_gibbous: "Avtakende måne", last_quarter: "Siste kvarter", waning_crescent: "Avtakende månesigd",
};
const contextNumber = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1, useGrouping: false });
function MoonContext({ moon }: { moon: MoonView }) {
  const reference = new Date(moon.referenceAt);
  const date = new Intl.DateTimeFormat("nb-NO", { timeZone: moon.timeZone, dateStyle: "long" }).format(reference);
  const time = new Intl.DateTimeFormat("nb-NO", { timeZone: moon.timeZone, hour: "2-digit", minute: "2-digit" }).format(reference);
  return <section className="stack gap-2" aria-label="Beregnet månefase">
    <div className="wrap"><Moon className="metric-icon" aria-hidden="true"/><h3 className="text-sm font-semibold">Månefase</h3><Badge variant="outline">Beregnet</Badge></div>
    <p className="font-medium">{moonPhaseLabel[moon.phase]}</p>
    <p className="text-sm">{contextNumber.format(moon.illuminationPercent)} % av måneskiven er belyst.</p>
    <p className="subtle break-words">Beregnet for {date} kl. {time} ({moon.timeZone}).</p>
  </section>;
}
export function Weather({ weather, moon }: { weather: WeatherView | null; moon?: MoonView | null }) {
  const moonContext = moon ? <><Separator/><MoonContext moon={moon}/></> : null;
  if (!weather) return <div className="stack"><EmptyState title="Ingen værdata">Legg til et sted og et opphold under Meg → Steder og opphold. Da kan LifeHint hente tilgjengelig vær for riktig sted og tidspunkt.</EmptyState>{moonContext}</div>;
  const fields = [weather.temperature, weather.cloudCover, weather.precipitation, weather.windSpeed, weather.airPressure].filter((value) => typeof value === "number" && Number.isFinite(value)).length;
  const pressure = typeof weather.airPressure === "number" && Number.isFinite(weather.airPressure) ? `${contextNumber.format(weather.airPressure)} hPa` : "Mangler";
  const zone = weather.timeZone ?? "UTC";
  const stamp = (at: string) => new Intl.DateTimeFormat("nb-NO", { timeZone: zone, dateStyle: "short", timeStyle: "short" }).format(new Date(at));
  return <div className="stack">
    <div className="row"><div className="wrap"><CloudSun className="metric-icon"/><span className="metric-value">{weather.temperature ?? "—"}<span className="metric-unit">°C</span></span></div><Badge variant="secondary">{weather.type === "forecast" ? "Værvarsel" : weather.type === "observed" ? "Målt vær" : "Egen opplevelse"}</Badge></div>
    <p className="wrap subtle"><MapPin className="size-4"/>{weather.placeName} · {formatDate(weather.date, false)}</p>
    <div className="data-row"><span>Skydekke</span><span>{weather.cloudCover ?? "Mangler"}{weather.cloudCover !== null && " %"}</span></div>
    <div className="row"><span>Vind</span><span>{weather.windSpeed ?? "Mangler"}{weather.windSpeed !== null && " m/s"}</span></div>
    <div className="row"><span>Nedbør</span><span>{weather.precipitation ?? "Mangler"}{weather.precipitation !== null && " mm"}</span></div>
    <div className="row"><span>Lufttrykk (havnivå)</span><span className="whitespace-nowrap tabular-nums">{pressure}</span></div>
    <div className="subtle stack gap-2"><p>{weather.label} · {weather.source.toUpperCase()}<br/>Hentet {timeLabel(weather.fetchedAt)} · {fields} av 5 væropplysninger tilgjengelige</p>{weather.observedAt && <p>Tidspunkt: {stamp(weather.observedAt)} ({zone}). Verdien gjelder ett tidspunkt. Gjennomsnitt for perioden er ikke beregnet.</p>}{weather.timeWindow && <p>Bekreftet tidsrom: {stamp(weather.timeWindow.startAt)}–{stamp(weather.timeWindow.endAt)} ({zone}){weather.temporalCoverage !== undefined && ` · dekning i tidsrommet ${Math.round(weather.temporalCoverage * 100)} %`}</p>}{weather.source !== "manual" && <p>{weather.attribution ?? "Meteorologisk institutt (MET Norway), CC BY 4.0"}</p>}</div>
    {moonContext}
  </div>;
}
export function Activities({ activities }: { activities: ActivityRecord[] }) { return activities.length ? <div>{activities.map((item) => <div className="data-row" key={item.id}><div><strong>{item.name}</strong><p className="subtle">{timeLabel(item.startAt)} · {duration(item.durationSeconds)}{item.distanceMeters !== null && ` · ${(item.distanceMeters / 1000).toLocaleString("nb-NO")} km`}</p></div><Source source={item.source}/></div>)}</div> : <EmptyState title="Ingen aktiviteter å vise">Aktiviteter vises her når de er hentet fra Garmin eller importert.</EmptyState>; }
export function HistoryCharts({ days }: { days: DayView[] }) {
  const groups = new Map<string, { label: string; unit: string; code: string }>();
  days.forEach((day) => day.metrics.forEach((metric) => groups.set(`${metric.code}:${metric.unit}`, { label: metric.label, unit: metric.unit, code: metric.code })));
  return <div className="equal-columns">{[...groups.entries()].map(([key, group]) => { const chartData = days.filter((day) => day.kind === "day").map((day) => ({ date: day.date, value: day.metrics.find((m) => m.code === group.code && m.unit === group.unit)?.value ?? null })); return <Panel title={group.label} description={group.unit} key={key}><ChartContainer className="chart-panel" config={{ value: { label: group.label, color: "var(--chart-1)" } }}><LineChart data={chartData} accessibilityLayer margin={{ left: -17, right: 10, top: 15 }}><CartesianGrid vertical={false}/><XAxis dataKey="date" tickFormatter={(date: string) => date.slice(8)} tickLine={false} axisLine={false}/><YAxis tickLine={false} axisLine={false}/><ChartTooltip content={<ChartTooltipContent/>}/><Line dataKey="value" type="linear" stroke="var(--color-value)" strokeWidth={2} dot={{ r: 3 }} connectNulls={false}/></LineChart></ChartContainer></Panel>; })}</div>;
}
export function DayDetail({ day }: { day: DayView }) { return <div className="stack"><div className="row"><Badge variant="outline">{day.kind === "night" ? "Natten til" : "Dag"} {formatDate(day.date, false)}</Badge><Button variant="outline" size="sm" asChild><Link href={`/register?date=${day.date}&kind=${day.kind}`}>{day.entry ? "Endre registrering" : "Registrer denne datoen"}</Link></Button></div>{day.entry ? <div><p className="subtle">{day.kind === "day" ? "Energi" : "Opplevd søvn"}: {(day.kind === "day" ? day.entry.energy : day.entry.quality) ?? "Ikke fylt ut"} / 5</p><p className="mt-2 whitespace-pre-wrap">{day.entry.note}</p><div className="wrap mt-3">{day.entry.factors.map((factor) => <Badge key={factor.code} variant="secondary">{factor.label}: {factor.value === true ? "Ja" : factor.value === false ? "Nei" : String(factor.value ?? "Ukjent")}</Badge>)}</div>{day.entry.symptoms.map((s) => <p key={s.code} className="subtle mt-2">{s.label} · styrke {s.severity !== null && s.severity !== undefined ? `${s.severity} av 5` : "ikke oppgitt"}</p>)}<div className="wrap mt-3"><Source source={day.entry.source}/><span className="subtle">Sist endret {timeLabel(day.entry.updatedAt)} · versjon {day.entry.revision}</span></div></div> : <p className="subtle">Ingen egenregistrering for denne {day.kind === "night" ? "natten" : "dagen"}.</p>}{day.sleep && <SleepView sleep={day.sleep}/>}<Activities activities={day.activities}/>{day.events.map((event) => <div key={event.id}><strong>{event.title}</strong><p className="subtle">{event.notes}</p></div>)}{(day.weather || day.moon) && <Weather weather={day.weather} moon={day.moon}/>}</div>; }
