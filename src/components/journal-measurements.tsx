import { Activity, BatteryMedium, BatteryCharging, Bed, Heart, Moon, Sunrise, Waves, type LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Bar, BarChart, XAxis, YAxis } from "recharts";
import type { GarminHrvContext, LocalDate, Metric, SleepSession } from "@/contracts";
import { duration } from "@/components/common";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";
import { dailyMetricReadings, pickDailyMetric } from "@/domain/daily-metrics";
import { journalMetricDisplay } from "@/lib/metric-display";
import styles from "./journal-measurements.module.css";

function Reading({ label, icon: Icon, children }: { label: string; icon?: LucideIcon; children: ReactNode }) {
  return <div className={styles.reading}>
    <dt>{label}{Icon && <Icon aria-hidden="true"/>}</dt>
    <dd>{children}</dd>
  </div>;
}

function MetricReading({ label, icon, metric }: { label: string; icon: LucideIcon; metric?: Metric }) {
  const { value, unit } = journalMetricDisplay(metric);
  return <Reading label={label} icon={icon}>
    {metric?.value == null
      ? <span className={styles.missing}>Mangler</span>
      : <span>{value}{unit && <small> {unit}</small>}</span>}
  </Reading>;
}

function BodyBatteryReading({ label, icon, metric }: { label: string; icon: LucideIcon; metric?: Metric }) {
  const score = metric?.value;
  const { value, unit } = journalMetricDisplay(metric);
  return <Reading label={label} icon={icon}>
    {score == null || !Number.isFinite(score) ? <span className={styles.missing}>Mangler</span> : <>
      <span>{value}{unit && <small> {unit}</small>}</span>
      {score >= 0 && score <= 100 && <div className={styles.batteryScale}>
        <meter className={styles.batteryMeter} min={0} max={100} value={score}
          aria-label={label} aria-valuetext={`${value} av 100 poeng`}/>
        <div className={styles.batteryTicks} aria-hidden="true"><span>0</span><span>100</span></div>
      </div>}
    </>}
  </Reading>;
}

function SleepTime({ at, timeZone }: { at: string | null; timeZone: string }) {
  if (!at) return <span className={styles.missing}>Mangler</span>;
  const time = new Intl.DateTimeFormat("nb-NO", { timeZone, hour: "2-digit", minute: "2-digit" });
  return <time dateTime={at}>{time.format(new Date(at))}</time>;
}

function SleepPeriod({ sleep, score, timeZone }: { sleep: SleepSession | null; score?: number | null; timeZone: string }) {
  const zone = sleep?.timeZone ?? timeZone;
  return <section className={styles.sleepPeriod} aria-label="Søvnperioden">
    <dl className={styles.sleepTotals}>
      {sleep && <div><dt>Søvnlengde</dt><dd>{duration(sleep.durationSeconds)}</dd></div>}
      <div><dt>Søvnscore</dt><dd>{score ?? <span className={styles.missing}>Mangler</span>}</dd></div>
    </dl>
    {sleep && <dl className={styles.sleepTimeline}>
      <div><dt><Bed aria-hidden="true"/>Søvnstart</dt><dd><SleepTime at={sleep.startAt} timeZone={zone}/></dd></div>
      <div><dt><Sunrise aria-hidden="true"/>Oppvåkning</dt><dd><SleepTime at={sleep.endAt} timeZone={zone}/></dd></div>
    </dl>}
  </section>;
}

const sleepStages = {
  deepSeconds: { label: "Dyp søvn", color: "var(--chart-1)" },
  lightSeconds: { label: "Lett søvn", color: "var(--chart-2)" },
  remSeconds: { label: "REM-søvn", color: "var(--chart-3)" },
  awakeSeconds: { label: "Våken", color: "var(--chart-4)" },
} satisfies ChartConfig;

function SleepStagesChart({ sleep }: { sleep: SleepSession }) {
  const stages = (Object.keys(sleepStages) as (keyof typeof sleepStages)[]).map(key => ({
    key,
    label: sleepStages[key].label,
    seconds: sleep[key] ?? null,
    fill: `var(--color-${key})`,
  }));
  if (stages.every(stage => stage.seconds === null)) return null;
  const maximumSeconds = Math.max(1, ...stages.map(stage => stage.seconds ?? 0));
  return <figure className={styles.stages}>
    <figcaption className="section-label">Søvnfaser</figcaption>
    <div className={styles.stageComparison}>
      <ChartContainer aria-hidden="true" config={sleepStages} className={styles.stageChart} initialDimension={{ width: 160, height: 128 }}>
        <BarChart data={stages} layout="vertical" accessibilityLayer={false} margin={{ top: 0, right: 0, bottom: 0, left: 0 }}>
          <XAxis type="number" domain={[0, maximumSeconds]} hide/>
          <YAxis type="category" dataKey="key" hide/>
          <Bar dataKey="seconds" barSize={9} radius={3} isAnimationActive={false}/>
        </BarChart>
      </ChartContainer>
      <dl className={styles.stageValues}>
        {stages.map(({ key, label, seconds }) => <div key={key}>
          <dt>{label}</dt>
          <dd>{seconds === null ? <span className={styles.missing}>Mangler</span> : duration(seconds)}</dd>
        </div>)}
      </dl>
    </div>
  </figure>;
}

const noMetrics: readonly Metric[] = [];
const restlessnessLabels = { EXCELLENT: "Svært god", GOOD: "God", FAIR: "Middels", POOR: "Dårlig" };

export function SleepView({ sleep, metrics = noMetrics, timeZone = "Europe/Oslo" }: { sleep: SleepSession | null; metrics?: readonly Metric[]; timeZone?: string }) {
  const [hrv, restingHr] = dailyMetricReadings(metrics);
  const wakeBattery = pickDailyMetric(metrics, ["body_battery_morning", "body_battery_wake"]);
  const stress = pickDailyMetric(metrics, ["stress_overnight"]);
  const pulse = pickDailyMetric(metrics, ["heart_rate_overnight_average"]);
  const restlessness = pickDailyMetric(metrics, ["sleep_restlessness_score"]);
  const charge = pickDailyMetric(metrics, ["body_battery_overnight_charged"]);
  const score = sleep?.score != null ? sleep.score : pickDailyMetric(metrics, ["sleep_score"])?.value;
  const hasMeasurements = [hrv.metric, restingHr.metric, wakeBattery, stress, pulse, restlessness, charge].some(metric => metric?.value != null) || score != null;
  if (!sleep && !hasMeasurements) return <p className="prose-note">Ingen søvnmålinger for denne natten. Du kan registrere hvordan du sov.</p>;
  return <>
    {(sleep || score != null) && <SleepPeriod sleep={sleep} score={score} timeZone={timeZone}/>}
    {sleep && <SleepStagesChart sleep={sleep}/>}
    <dl className={styles.readings}>
      <MetricReading label={hrv.label} icon={Activity} metric={hrv.metric}/>
      <MetricReading label={restingHr.label} icon={Heart} metric={restingHr.metric}/>
      <BodyBatteryReading label="Body Battery ved oppvåkning" icon={BatteryMedium} metric={wakeBattery}/>
      <MetricReading label="Stress gjennom natten" icon={Waves} metric={stress}/>
      <MetricReading label="Snittpuls gjennom natten" icon={Heart} metric={pulse}/>
      {restlessness?.value == null && sleep?.restlessness ? <Reading label="Uro i søvnen" icon={Moon}>
        <span>{restlessnessLabels[sleep.restlessness]}</span>
      </Reading> : <MetricReading label="Uro i søvnen" icon={Moon} metric={restlessness}/>}
      <BodyBatteryReading label="Body Battery ladet i søvn" icon={BatteryCharging} metric={charge}/>
    </dl>
  </>;
}

const hrvStatusLabels = { BALANCED: "Balansert", UNBALANCED: "Ubalansert", LOW: "Lav", POOR: "Dårlig" };
const formatHrvNumber = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

function HrvBaseline({ value, baseline: { lower, upper } }: { value: number; baseline: NonNullable<GarminHrvContext["baseline"]> }) {
  const padding = Math.max(2, (upper - lower) * .35);
  const start = Math.max(0, Math.min(lower, value) - padding);
  const end = Math.max(upper, value) + padding;
  const position = (reading: number) => `${(reading - start) * 100 / (end - start)}%`;
  const relativePosition = value < lower ? "Under normalområdet" : value > upper ? "Over normalområdet" : "Innenfor normalområdet";
  return <figure className={styles.hrvBaseline}>
    <figcaption><span>Personlig normalområde</span><strong>{formatHrvNumber.format(lower)}–{formatHrvNumber.format(upper)} ms</strong></figcaption>
    <div className={styles.hrvTrack} aria-hidden="true">
      <span className={styles.hrvBand} style={{ insetInlineStart: position(lower), insetInlineEnd: `calc(100% - ${position(upper)})` }}/>
      <span className={styles.hrvMarker} style={{ insetInlineStart: position(value) }}/>
    </div>
    <p className={styles.hrvRelation}>{relativePosition}</p>
  </figure>;
}

function RollingHrvReading({ value, context }: { value: number; context?: GarminHrvContext | null }) {
  const titleId = useId();
  const status = context?.status;
  const baseline = status === "POOR" ? null : context?.baseline;
  return <section className={styles.hrvReading} aria-labelledby={titleId} data-garmin-status={status ?? undefined}>
    <div className={styles.hrvHeading}>
      <h4 id={titleId}>HRV-snitt siste 7 netter</h4>
      {status && <span className={styles.hrvStatus}>Garmin · {hrvStatusLabels[status]}</span>}
    </div>
    <p className={styles.hrvValue}>{formatHrvNumber.format(value)} <small>ms</small></p>
    {baseline && <HrvBaseline value={value} baseline={baseline}/>}
  </section>;
}

export function DayMeasurements({ metrics, date, today, garminHrv }: {
  metrics: readonly Metric[]; date: LocalDate; today: boolean; garminHrv?: GarminHrvContext | null;
}) {
  const dailyHrv = pickDailyMetric(metrics, ["hrv_daily_average"]);
  const rollingHrv = metrics.find(metric => metric.date === date && metric.code === "hrv_7day" && metric.source.provider === "garmin" && metric.unit === "ms"
    && metric.value != null && Number.isFinite(metric.value) && metric.value > 0);
  return <>
    <h3 className="section-label">Dagsmålinger</h3>
    {today && <p className="subtle">Hittil i dag</p>}
    <dl className={styles.readings}>
      <MetricReading label="Gjennomsnittlig stress" icon={Waves} metric={pickDailyMetric(metrics, ["stress"])}/>
      <MetricReading label="Gjennomsnittspuls" icon={Heart} metric={pickDailyMetric(metrics, ["heart_rate_daily_average"])}/>
      {dailyHrv?.value != null && <MetricReading label="HRV-snitt for dagen" icon={Activity} metric={dailyHrv}/>}
    </dl>
    {rollingHrv?.value != null && <RollingHrvReading value={rollingHrv.value} context={garminHrv}/>}
  </>;
}
