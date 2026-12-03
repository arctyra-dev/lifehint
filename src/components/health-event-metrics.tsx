"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import type { EventMetricsView } from "@/domain/event-metrics";
import { formatDate, useResource } from "@/hooks/use-resource";
import { Button } from "@/components/ui/button";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import styles from "./health-event-metrics.module.css";

type Series = EventMetricsView["series"][number];
const numberFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
function unitLabel(unit: string) { return ({ score: "poeng", steps: "skritt", s: "timer" } as Record<string, string>)[unit] ?? unit; }
function valueLabel(series: Series, value: number, plotted = false) {
  if (series.code === "sleep_duration" && series.unit === "s") {
    const minutes = Math.round((plotted ? value * 3600 : value) / 60);
    return `${Math.floor(minutes / 60)} t ${minutes % 60} min`;
  }
  return `${numberFormat.format(value)} ${unitLabel(series.unit)}`;
}
function MetricSeries({ series }: { series: Series }) {
  const points = series.points.map(point => ({ ...point, value: point.value !== null && series.code === "sleep_duration" && series.unit === "s" ? point.value / 3600 : point.value }));
  return <section className={styles.metric} aria-label={series.label}>
    <div className={styles.metricHeading}><h5>{series.label}</h5><span>{unitLabel(series.unit)}</span></div>
    <p className="subtle">{series.observedDays} av {series.points.length} dager med måling</p>
    {series.observedDays > 0 ? <ChartContainer className={styles.chart} config={{ value: { label: series.label, color: "var(--chart-1)" } }} aria-label={`${series.label} gjennom perioden`}>
      <LineChart accessibilityLayer data={points} margin={{ left: 0, right: 10, top: 12, bottom: 0 }}>
        <CartesianGrid vertical={false}/>
        <XAxis dataKey="date" tickFormatter={(date: string) => `${date.slice(8)}.${date.slice(5, 7)}`} minTickGap={30} tickLine={false} axisLine={false}/>
        <YAxis width={42} tickFormatter={(value: number) => numberFormat.format(value)} tickLine={false} axisLine={false}/>
        <ChartTooltip content={<ChartTooltipContent labelFormatter={(_, payload) => payload[0]?.payload?.date ? formatDate(String(payload[0].payload.date)) : ""} formatter={value => valueLabel(series, Number(value), true)}/>}/>
        <Line dataKey="value" type="linear" connectNulls={false} stroke="var(--color-value)" strokeWidth={2} dot={{ r: 2 }} isAnimationActive={false}/>
      </LineChart>
    </ChartContainer> : <p className="subtle">Ingen målinger for {series.label.toLocaleLowerCase("nb-NO")} i tidsrommet.</p>}
    <details className={styles.values}><summary>Vis verdier for {series.label}</summary><div className={styles.tableScroll} tabIndex={0} role="region" aria-label={`Verdier for ${series.label}`}><table><caption className="sr-only">{series.label}, daglige Garmin-målinger</caption><thead><tr><th scope="col">Dato</th><th scope="col">Verdi</th></tr></thead><tbody>{series.points.map(point => <tr key={point.date}><th scope="row"><time dateTime={point.date}>{formatDate(point.date)}</time></th><td>{point.value === null ? "Mangler" : valueLabel(series, point.value)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

export function EventMetricsData({ data }: { data: EventMetricsView }) {
  const hasMeasurements = data.series.some(series => series.observedDays > 0);
  return <div className={styles.content}>
    <p className="subtle">Viser målinger {formatDate(data.displayedInterval.from)} – {formatDate(data.displayedInterval.to)}, begge datoer inkludert. Garmin · {data.timeZone}.</p>
    {data.endUnknown && <p className="subtle">Sluttdato er ikke oppgitt. Dette er et avgrenset visningstidsrom, og betyr ikke at hendelsen fortsatt pågår.</p>}
    {hasMeasurements ? <><p className="subtle">Hvert diagram har egen skala. Manglende målinger vises som hull.</p><div className={styles.grid}>{data.series.filter(series => series.observedDays > 0).map(series => <MetricSeries key={`${series.code}:${series.unit}`} series={series}/>)}</div></> : <p role="status">Ingen Garmin-målinger i dette tidsrommet.</p>}
  </div>;
}

function EventMetricsResource({ eventId }: { eventId: string }) {
  const container = useRef<HTMLDetailsElement>(null);
  const [visible, setVisible] = useState(false);
  const [activated, setActivated] = useState(false);
  const [open, setOpen] = useState(true);
  const [from, setFrom] = useState<string | null>(null);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    if (!("IntersectionObserver" in window)) { const frame = requestAnimationFrame(() => { setVisible(true); setActivated(true); }); return () => cancelAnimationFrame(frame); }
    const observer = new IntersectionObserver(entries => { const inView = entries.some(entry => entry.isIntersecting); setVisible(inView); if (inView) setActivated(true); }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const path = activated ? `events/${encodeURIComponent(eventId)}/metrics${from ? `?from=${encodeURIComponent(from)}` : ""}` : null;
  const resource = useResource<EventMetricsView>(path);
  const [lastSuccess, setLastSuccess] = useState<{ path: string | null; data: EventMetricsView } | null>(null);
  const reload = resource.reload;
  useEffect(() => {
    if (!visible || !open) return;
    const refresh = () => { if (document.visibilityState === "visible") reload(); };
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [visible, open, reload]);
  const received = resource.data && Array.isArray(resource.data.series) ? resource.data : undefined;
  // Keep the successful DOM/data during transient refresh errors, scoped to this endpoint.
  if (received && (lastSuccess?.path !== path || lastSuccess.data !== received)) setLastSuccess({ path, data: received });
  const data = received ?? (lastSuccess?.path === path ? lastSuccess.data : undefined);
  return <details className={styles.container} ref={container} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Målinger i perioden</summary>
    {open && <div className={styles.content}>
      {resource.loading && <p role="status" className="subtle">Henter Garmin-målinger …</p>}
      {(resource.error || (resource.data && !received)) && <div role="alert" className={styles.content}><p>{data ? "Viser sist hentede målinger. Oppdateringen kunne ikke hentes. Prøv igjen." : "Målingene kunne ikke hentes. Prøv igjen."}</p><Button type="button" variant="outline" size="sm" onClick={resource.reload}>Prøv målingene igjen</Button></div>}
      {data && <><EventMetricsData data={data}/>{(data.previousFrom || data.nextFrom) && <nav className={styles.paging} aria-label="Måleperioder"><Button type="button" variant="outline" size="sm" disabled={!data.previousFrom} onClick={() => setFrom(data.previousFrom)}><ChevronLeft data-icon="inline-start"/>Forrige periode</Button><Button type="button" variant="outline" size="sm" disabled={!data.nextFrom} onClick={() => setFrom(data.nextFrom)}>Neste periode<ChevronRight data-icon="inline-end"/></Button></nav>}</>}
    </div>}
  </details>;
}

/** One resource lifecycle per event revision; measurements stay in memory only. */
export function HealthEventMetrics({ eventId, revision }: { eventId: string; revision?: number }) {
  return <EventMetricsResource key={`${eventId}:${revision ?? 0}`} eventId={eventId}/>;
}
