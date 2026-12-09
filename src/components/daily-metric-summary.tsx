import type { Metric, SourceRef } from "@/contracts";
import { dailyMetricReadings } from "@/domain/daily-metrics";
import { journalMetricDisplay } from "@/lib/metric-display";
import styles from "./daily-detail.module.css";

export function DailyMetricSummary({ metrics }: { metrics: Metric[] }) {
  const readings = dailyMetricReadings(metrics);

  const sourceName = (source: SourceRef) => source.label ?? ({ garmin: "Garmin", manual: "Egenregistrert", sheet: "Søvnhistorikk", prototype: "Importert", demo: "Syntetisk demo", met: "MET", frost: "Frost" }[source.provider]);
  const sources = new Map(readings.flatMap(reading => reading.metric ? [[`${reading.metric.source.provider}:${sourceName(reading.metric.source)}`, sourceName(reading.metric.source)] as const] : []));
  const commonSource = sources.size === 1 ? [...sources.values()][0] : null;
  return <div className={styles.compactMetrics}>
    <dl className={styles.metrics}>
      {readings.map(({ key, label, metric }) => {
        const { value, unit } = journalMetricDisplay(metric);
        return <div key={key}>
          <dt>{label}</dt>
          <dd>
            <span className={styles.metricValue} aria-label={metric?.value == null ? "Ingen måling" : undefined}>{value}{unit && <span className={styles.unit}> {unit}</span>}</span>
            {!commonSource && metric && <span className={styles.metricSource}>{sourceName(metric.source)}</span>}
          </dd>
        </div>;
      })}
    </dl>
    {commonSource && <p className={styles.sourceSummary}>Kilde: {commonSource}</p>}
  </div>;
}
