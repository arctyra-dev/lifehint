"use client";

import { useId, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Dot, Line, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from "@/components/ui/chart";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate } from "@/hooks/use-resource";
import type { Metric } from "@/contracts";
import { historyFormattedReading, historyTrendUnit, historyTrendValue, type HistoryTrendPanel } from "@/lib/history-chart";
import styles from "./history-client.module.css";

const formatter = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });
const sourceLabels = { garmin: "Garmin", manual: "Egenregistrert", sheet: "Søvnhistorikk", prototype: "Importert", demo: "Syntetisk demo", met: "MET", frost: "Frost" };
const strokes = [undefined, "6 4", "2 4"];
const axisTick = { fill: "var(--muted-foreground)", fontSize: 12 };
const baselineLabel = "Personlig normalområde";
const baselineColor = "var(--chart-4)";
const formatBaseline = ({ lower, upper }: { lower: number; upper: number }) =>
  `${formatter.format(lower)}–${formatter.format(upper)} ms`;

function HistoryChart({ panel, dates, syncId }: { panel: HistoryTrendPanel; dates: string[]; syncId: string }) {
  const [showValues, setShowValues] = useState(false);
  const baselines = panel.hrvBaselines;
  const config: ChartConfig = Object.fromEntries(panel.series.map((series, i) => [
    series.id, { label: series.label, color: `var(--chart-${i % 5 + 1})` },
  ]));
  if (baselines) config.hrvBaseline = { label: baselineLabel, color: baselineColor };
  const points = dates.map(date => {
    const baseline = baselines?.get(date);
    return { date, hrvBaseline: baseline ? [baseline.lower, baseline.upper] : null,
      ...Object.fromEntries(panel.series.map(({ id, readings }) => {
        const value = readings.get(date)?.value;
        return [id, value == null ? null : historyTrendValue(panel.metric, value)];
      })),
    };
  });
  const recordedDates = dates.filter(date => panel.series.some(series => series.readings.has(date)));
  const latestFirst = [...recordedDates].reverse();
  const latestBaselineDate = latestFirst.find(date => baselines?.has(date));
  const latestBaseline = latestBaselineDate ? baselines?.get(latestBaselineDate) : undefined;
  const observation = (id: string, date: unknown) =>
    typeof date === "string" ? panel.series.find(series => series.id === id)?.readings.get(date) : undefined;
  const sourceFor = (metric: Metric) => metric.source.label ?? sourceLabels[metric.source.provider];
  const unit = historyTrendUnit(panel.metric);

  return <Card className={styles.chartCard}>
    <CardHeader className={styles.chartHeader}>
      <CardTitle><h3>{panel.title}</h3></CardTitle>
      <p className="subtle">{unit}</p>
    </CardHeader>
    <CardContent className={styles.chartBody}>
      <dl className={styles.chartReadings}>
        {panel.series.map((series, i) => {
          const latestDate = latestFirst.find(date => series.readings.has(date));
          const latest = latestDate ? series.readings.get(latestDate) : undefined;
          return <div key={series.id}>
            <dt className={panel.series.length === 1 && panel.title === series.label ? "sr-only" : undefined}>
              <span aria-hidden="true" className={styles.chartSwatch} style={{ borderTopColor: config[series.id].color, borderTopStyle: i ? "dashed" : "solid" }}/>{series.label}
            </dt>
            <dd>{latest && <><strong>{historyFormattedReading(latest)}</strong><time dateTime={latest.date}>{formatDate(latest.date, false)}</time></>}</dd>
          </div>;
        })}
        {latestBaselineDate && latestBaseline && <div>
          <dt><span aria-hidden="true" className={styles.baselineSwatch}/>{baselineLabel}</dt>
          <dd><strong>{formatBaseline(latestBaseline)}</strong><time dateTime={latestBaselineDate}>{formatDate(latestBaselineDate, false)}</time></dd>
        </div>}
      </dl>
      <ChartContainer className={styles.chartPlot} config={config}>
        <ComposedChart accessibilityLayer aria-label={panel.title} data={points} syncId={syncId} syncMethod="value" barCategoryGap={0} margin={{ right: 12, top: 8, bottom: 2 }}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="date" tick={axisTick} tickLine={false} axisLine={false} minTickGap={24} tickFormatter={date => formatDate(date, false)}/>
          <YAxis width="auto" tick={axisTick} tickLine={false} axisLine={false} tickCount={4} tickFormatter={value => formatter.format(value)}
            domain={panel.metric.unit === "av 5" ? [1, 5] : ["auto", "auto"]}/>
          <ChartTooltip cursor={{ className: styles.chartCursor }} content={<ChartTooltipContent labelFormatter={label => typeof label === "string" ? formatDate(label) : ""}
            formatter={(_value, _name, item) => {
              if (item.dataKey === "hrvBaseline") {
                const baseline = baselines?.get(item.payload?.date);
                return baseline && <div className="grid gap-1"><span>{baselineLabel}</span><strong>{formatBaseline(baseline)}</strong><span className="text-muted-foreground">Garmin</span></div>;
              }
              const metric = observation(String(item.dataKey), item.payload?.date);
              const label = config[String(item.dataKey)]?.label;
              return metric && <div className="grid gap-1"><span>{label}</span><strong>{historyFormattedReading(metric)}</strong><span className="text-muted-foreground">{sourceFor(metric)}</span></div>;
            }}/>} />
          {baselines && <Bar dataKey="hrvBaseline" name={baselineLabel} fill={baselineColor} fillOpacity={0.3} isAnimationActive={false}/>}
          {panel.series.map((series, i) =>
            <Line key={series.id} name={series.label} dataKey={series.id} type="linear" stroke={`var(--color-${series.id})`}
              strokeDasharray={strokes[i % strokes.length]} strokeWidth={2} connectNulls={false} isAnimationActive={false}
              activeDot={{ r: 5, fill: "var(--card)", stroke: "var(--data-focus)", strokeWidth: 2 }}
              dot={props => {
                const { index, cx, cy } = props;
                if (cx == null || cy == null) return null;
                const isolated = !series.readings.has(dates[index - 1]) && !series.readings.has(dates[index + 1]);
                return (dates.length <= 14 || isolated) ? <Dot key={index} cx={cx} cy={cy} r={2.75} fill={`var(--color-${series.id})`} stroke="none"/> : null;
              }}/>)}
        </ComposedChart>
      </ChartContainer>
      <details className={styles.chartValues} onToggle={event => setShowValues(event.currentTarget.open)}>
        <summary>Vis måleverdier<span className="sr-only"> for {panel.title}</span></summary>
        {showValues && <Table>
          <TableCaption>{panel.title} · {recordedDates.length} {recordedDates.length === 1 ? "dato" : "datoer"}</TableCaption>
          <TableHeader><TableRow><TableHead scope="col">Dato</TableHead>{panel.series.map(series => <TableHead scope="col" key={series.id}>{series.label}</TableHead>)}{baselines && <TableHead scope="col">{baselineLabel}</TableHead>}</TableRow></TableHeader>
          <TableBody>{latestFirst.map(date => {
            const baseline = baselines?.get(date);
            return <TableRow key={date}>
              <th scope="row"><time dateTime={date}>{formatDate(date)}</time></th>
              {panel.series.map(series => {
                const metric = series.readings.get(date);
                return <TableCell key={series.id}>{metric ? <>{historyFormattedReading(metric)}<br/><small>{sourceFor(metric)}</small></> : "Mangler"}</TableCell>;
              })}
              {baselines && <TableCell>{baseline ? <>{formatBaseline(baseline)}<br/><small>Garmin</small></> : "Mangler"}</TableCell>}
            </TableRow>;
          })}</TableBody>
        </Table>}
      </details>
    </CardContent>
  </Card>;
}

export function HistoryCharts({ panels, dates }: { panels: HistoryTrendPanel[]; dates: string[] }) {
  const id = useId();
  return <div className={styles.chartGrid}>
    {panels.map(panel => <HistoryChart key={panel.id} panel={panel} dates={dates} syncId={id}/>)}
  </div>;
}
