"use client";

import Link from "next/link";
import { ActivityWorkoutControl } from "./activity-workout";
import { CloudSun, MapPin, Moon, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import { Source, duration, timeLabel } from "@/components/common";
import { SleepView } from "@/components/journal-measurements";
import type { Activity as ActivityRecord, DayView, Insight, MoonView, WeatherView, WeatherDailyPeriod } from "@/contracts";
import { formatDate } from "@/hooks/use-resource";
import { metricDisplay } from "@/lib/metric-display";

const categoryLabel = { observation: "Observasjon", possible_relationship: "Mulig sammenheng", insufficient_data: "For lite grunnlag" };
export function InsightView({ insight, showTitle = true }: { insight: Insight; showTitle?: boolean }) { return <div className="stack"><div className="wrap"><Badge variant="secondary"><Sparkles data-icon="inline-start"/>{categoryLabel[insight.category]}</Badge>{insight.aiGenerated && <Badge variant="outline">Forklart med KI</Badge>}{insight.superseded && <Badge variant="outline">Tidligere versjon</Badge>}</div><div>{showTitle && <h3 className="section-label">{insight.title}</h3>}<p className="prose-note">{insight.text}</p></div><Dialog><DialogTrigger asChild><Button variant="outline" size="sm">Se grunnlaget</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Grunnlaget for vurderingen</DialogTitle></DialogHeader><p className="subtle">Beregnet {timeLabel(insight.generatedAt)} · versjon {insight.version}. Grunnlaget viser opplysningene som var tilgjengelige da vurderingen ble beregnet.</p>{insight.metrics.map((metric, i) => <div key={`${metric.code}-${i}`} className="data-row"><span>{metric.label}<br/><small>{metric.date}</small></span><span>{metricDisplay(metric).value} {metricDisplay(metric).unit}</span></div>)}<div className="wrap">{insight.sourceRefs.map((source, i) => <Source key={i} source={source}/>)}</div></DialogContent></Dialog></div>; }
const moonPhaseLabel: Record<MoonView["phase"], string> = {
  new: "Nymåne", waxing_crescent: "Voksende månesigd", first_quarter: "Første kvarter", waxing_gibbous: "Voksende måne",
  full: "Fullmåne", waning_gibbous: "Avtakende måne", last_quarter: "Siste kvarter", waning_crescent: "Avtakende månesigd",
};
const contextNumber = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1, useGrouping: false });
function MoonContext({ moon }: { moon: MoonView }) {
  return <div><div className="moon-compact" aria-label="Beregnet månefase"><Moon className="size-4" aria-hidden="true"/><span>{moonPhaseLabel[moon.phase]} · {contextNumber.format(moon.illuminationPercent)} % belyst</span></div><details className="subtle mt-2"><summary>Om måneberegningen</summary><p className="mt-2">Beregnet for {new Intl.DateTimeFormat("nb-NO", {timeZone: moon.timeZone, dateStyle: "long"}).format(new Date(moon.referenceAt))} kl. {new Intl.DateTimeFormat("nb-NO", {timeZone: moon.timeZone, hour: "2-digit", minute: "2-digit"}).format(new Date(moon.referenceAt))} ({moon.timeZone}).</p></details></div>;
}
function DailyWeatherPeriod({ period, title }: { period: WeatherDailyPeriod; title: string }) {
  const n = (value: number | null, unit: string) => value === null ? "Mangler" : `${contextNumber.format(value)} ${unit}`;
  const partial = period.precipitationCoveredHours < period.expectedHours;
  const forecast = title.startsWith("Varslet");
  return <section className="weather-period"><h4>{title}</h4><dl>
    <div><dt>Temperaturspenn</dt><dd>{period.temperatureMin === null || period.temperatureMax === null ? "Mangler" : `${contextNumber.format(period.temperatureMin)}–${contextNumber.format(period.temperatureMax)} °C`}</dd></div>
    <div><dt>Nedbør{partial && (forecast ? " (delvis varslet)" : " (delvis målt)")}</dt><dd>{n(period.precipitationTotal, "mm")}</dd></div>
    <div><dt>Høyeste middelvind</dt><dd>{n(period.maxMeanWindSpeed, "m/s")}</dd></div>
    <div><dt>Gjennomsnittlig lufttrykk</dt><dd>{n(period.meanAirPressure, "hPa")}</dd></div>
    <div><dt>Gjennomsnittlig skydekke</dt><dd>{n(period.meanCloudCover, "%")}</dd></div>
  </dl>{partial && <p className="subtle">Nedbørssummen dekker bare timene med komplette {forecast ? "varselintervaller" : "målinger"}.</p>}</section>;
}
export function Weather({ weather, moon, moonOnly = false }: { weather: WeatherView | null; moon?: MoonView | null; moonOnly?: boolean }) {
  if (moonOnly) return moon ? <MoonContext moon={moon}/> : null;
  const moonContext = moon ? <><Separator/><MoonContext moon={moon}/></> : null;
  if (!weather) return <div className="stack"><div><h3 className="section-label">Ingen værdata</h3><p className="prose-note">Velg sted eller registrer et opphold ved registreringen for å hente vær for denne dagen.</p></div>{moonContext}</div>;
  if (weather.dailySummary) return <div className="stack"><div className="weather-summary">{weather.dailySummary.segments.map((segment, i) => <section className="weather-place" key={`${segment.placeVersionId}:${segment.stayId ?? i}`}><h3 className="wrap font-semibold"><MapPin className="size-4" aria-hidden="true"/>{segment.placeName}</h3>{weather.dailySummary!.segments.length > 1 && <p className="subtle">{new Intl.DateTimeFormat("nb-NO", { timeZone: segment.timeZone ?? weather.dailySummary!.timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(segment.timeWindow.startAt))}–{new Intl.DateTimeFormat("nb-NO", { timeZone: segment.timeZone ?? weather.dailySummary!.timeZone, hour: "2-digit", minute: "2-digit" }).format(new Date(segment.timeWindow.endAt))}</p>}<div className="weather-periods">{segment.measured && <DailyWeatherPeriod period={segment.measured} title={weather.date === new Intl.DateTimeFormat("en-CA", {timeZone: segment.timeZone ?? weather.dailySummary!.timeZone}).format(new Date()) ? "Målt så langt" : "Målt vær"}/>} {segment.forecast && <DailyWeatherPeriod period={segment.forecast} title="Varslet resten av dagen"/>}</div></section>)}</div>{moonContext}<p className="subtle"><a href="https://www.met.no/" target="_blank" rel="noreferrer" className="underline">Meteorologisk institutt</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="underline">CC BY 4.0</a></p></div>;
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
    <details className="subtle"><summary>Om målingen og kilden</summary><div className="stack gap-2 mt-3"><p>{weather.label} · {weather.source.toUpperCase()}<br/>Hentet {timeLabel(weather.fetchedAt)} · {fields} av 5 væropplysninger tilgjengelige</p>{weather.observedAt && <p>Tidspunkt: {stamp(weather.observedAt)} ({zone}). Verdien gjelder ett tidspunkt. Gjennomsnitt for perioden er ikke beregnet.</p>}{weather.timeWindow && <p>Bekreftet tidsrom: {stamp(weather.timeWindow.startAt)}–{stamp(weather.timeWindow.endAt)} ({zone}){weather.temporalCoverage !== undefined && ` · dekning i tidsrommet ${Math.round(weather.temporalCoverage * 100)} %`}</p>}{weather.source !== "manual" && <p>{weather.attribution ?? "Meteorologisk institutt (MET Norway), CC BY 4.0"}</p>}</div></details>
    {moonContext}
  </div>;
}
export function Activities({ activities }: { activities: ActivityRecord[] }) { return activities.length ? <div>{activities.map((item) => <article className="data-row items-start gap-3" key={item.id} aria-label={item.name}><div className="min-w-0"><strong className="break-words">{item.name}</strong><p className="subtle">{timeLabel(item.startAt)} · {duration(item.durationSeconds)}{item.distanceMeters !== null && ` · ${(item.distanceMeters / 1000).toLocaleString("nb-NO")} km`}</p>{item.source.provider==='garmin'&&<ActivityWorkoutControl activity={item}/>}</div><Source source={item.source}/></article>)}</div> : <p className="prose-note">Ingen aktiviteter registrert denne dagen.</p>; }
export function DayDetail({ day }: { day: DayView }) { return <div className="stack"><div className="row"><Badge variant="outline">{day.kind === "night" ? "Natten til" : "Dag"} {formatDate(day.date, false)}</Badge><Button variant="outline" size="sm" asChild><Link href={`/register?date=${day.date}&kind=${day.kind}`}>{day.entry ? "Endre registrering" : "Registrer denne datoen"}</Link></Button></div>{day.entry ? <div><p className="subtle">{day.kind === "day" ? "Energi" : "Opplevd søvn"}: {(day.kind === "day" ? day.entry.energy : day.entry.quality) ?? "Ikke fylt ut"} / 5</p><p className="mt-2 whitespace-pre-wrap">{day.entry.note}</p><div className="wrap mt-3">{day.entry.factors.map((factor) => <Badge key={factor.code} variant="secondary">{factor.label}: {factor.value === true ? "Ja" : factor.value === false ? "Nei" : String(factor.value ?? "Ukjent")}</Badge>)}</div>{day.entry.symptoms.map((s) => <p key={s.code} className="subtle mt-2">{s.label} · styrke {s.severity !== null && s.severity !== undefined ? `${s.severity} av 5` : "ikke oppgitt"}</p>)}<div className="wrap mt-3"><Source source={day.entry.source}/><span className="subtle">Sist endret {timeLabel(day.entry.updatedAt)} · versjon {day.entry.revision}</span></div></div> : <p className="subtle">Ingen egenregistrering for denne {day.kind === "night" ? "natten" : "dagen"}.</p>}{day.sleep && <SleepView sleep={day.sleep}/>}<Activities activities={day.activities}/>{day.events.map((event) => <div key={event.id}><strong>{event.title}</strong><p className="subtle">{event.notes}</p></div>)}{(day.weather || day.moon) && <Weather weather={day.weather} moon={day.moon}/>}</div>; }
