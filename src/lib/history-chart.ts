import type { DayView, EntryKind, GarminHrvContext, Metric } from "@/contracts";
import { isSleepDuration, journalMetricDisplay } from "@/lib/metric-display";

const nightCodes = new Set([
  "body_battery_morning", "body_battery_wake", "body_battery_overnight_charged",
  "stress_overnight", "heart_rate_overnight_average", "hrv_overnight", "overnight_hrv", "hrv_7day",
]);

export function historyMeasurementPeriod(code: string): EntryKind {
  return nightCodes.has(code) || code.startsWith("sleep_") || code === "sleep" ? "night" : "day";
}

export function historyMetricKey({ code, unit }: Pick<Metric, "code" | "unit">): string {
  return `${code}:${unit}`;
}

const labels: Record<string, string> = {
  hrv_overnight: "HRV gjennom natten", overnight_hrv: "Nattlig HRV (eldre serie)",
  hrv_7day: "HRV, snitt siste 7 dager", hrv: "HRV (eldre serie)", resting_hr: "Hvilepuls",
  stress: "Gjennomsnittlig stress", stress_overnight: "Stress gjennom natten",
  heart_rate_daily_average: "Snittpuls for dagen", heart_rate_overnight_average: "Snittpuls gjennom natten",
};

export const historyMetricPresets = [
  { key: "sleep", label: "Søvn og restitusjon", codes: ["sleep_duration", "sleep", "sleep_duration_hours", "sleep_score", "hrv_overnight", "hrv_7day", "body_battery_morning", "body_battery_wake", "journal_quality"] },
  { key: "pulse", label: "Puls og stress", codes: ["heart_rate_daily_average", "heart_rate_overnight_average", "resting_hr", "stress", "stress_overnight"] },
  { key: "activity", label: "Aktivitet og energi", codes: ["steps", "journal_energy", "weight"] },
] as const;

export type HistoryMetricOption = Pick<Metric, "code" | "label" | "unit">;
export function historyMetricOptions(days: DayView[]): [string, HistoryMetricOption][] {
  const found = new Map<string, HistoryMetricOption>();
  for (const day of days) {
    for (const m of day.metrics) {
      if (m.date !== day.date || m.value == null || !Number.isFinite(m.value)) continue;
      found.set(historyMetricKey(m), { code: m.code, unit: m.unit, label: labels[m.code] ?? m.label });
    }
  }
  return [...found];
}

export function historyDefaultMetrics(options: [string, HistoryMetricOption][], codes: readonly string[]): string[] {
  const matching = codes.flatMap(code => {
    const entry = options.find(([, metric]) => metric.code === code);
    return entry ? [entry[0]] : [];
  });
  return matching.length ? matching : options.slice(0, 2).map(([key]) => key);
}

export interface HistoryTrendSeries {
  id: string;
  label: string;
  readings: Map<string, Metric>;
}
export interface HistoryTrendPanel {
  id: string;
  title: string;
  metric: HistoryMetricOption;
  series: HistoryTrendSeries[];
  hrvBaselines?: Map<string, NonNullable<GarminHrvContext["baseline"]>>;
}

function comparisonPanel(metric: HistoryMetricOption) {
  const { code, unit } = metric;
  if (unit === "ms" && ["hrv_overnight", "hrv_7day"].includes(code)) return { id: "comparison-hrv", title: "Pulsvariasjon (HRV)" };
  if (unit === "bpm" && ["resting_hr", "heart_rate_daily_average", "heart_rate_overnight_average"].includes(code)) return { id: "comparison-pulse", title: "Puls" };
  if (unit === "score" && ["stress", "stress_overnight"].includes(code)) return { id: "comparison-stress", title: "Stress" };
  if (unit === "av 5" && ["journal_energy", "journal_quality"].includes(code)) return { id: "comparison-ratings", title: "Opplevd søvn og energi" };
  return { id: historyMetricKey(metric), title: metric.label };
}

export function historyTrendPanels(days: DayView[], options: [string, HistoryMetricOption][], selected: string[]): HistoryTrendPanel[] {
  const metrics = new Map(options);
  const byKey = new Map(selected.map(key => [key, { day: new Map<string, Metric>(), night: new Map<string, Metric>() }]));
  const hrvBaselines = new Map<string, NonNullable<GarminHrvContext["baseline"]>>();
  for (const day of days) {
    for (const m of day.metrics) {
      if (m.date !== day.date || m.value == null || !Number.isFinite(m.value)) continue;
      const key = historyMetricKey(m);
      byKey.get(key)?.[day.kind].set(day.date, m);
      if (key === "hrv_7day:ms" && byKey.has(key) && m.source.provider === "garmin" && day.garminHrv?.baseline) {
        hrvBaselines.set(day.date, day.garminHrv.baseline);
      }
    }
  }
  const panels = new Map<string, HistoryTrendPanel>();
  for (const [key, periods] of byKey) {
    const metric = metrics.get(key);
    if (!metric) continue;
    const group = comparisonPanel(metric);
    const panel = panels.get(group.id) ?? { ...group, metric, series: [] };
    const both = periods.day.size > 0 && periods.night.size > 0;
    for (const kind of ["day", "night"] as const) {
      if (!periods[kind].size) continue;
      const label = both ? `${metric.label} · ${kind === "day" ? "dag" : "natten til"}` : metric.label;
      panel.series.push({ id: `serie${panel.series.length}`, label, readings: periods[kind] });
    }
    if (panel.series.length) panels.set(group.id, panel);
  }
  const hrvPanel = panels.get("comparison-hrv");
  if (hrvPanel && hrvBaselines.size) hrvPanel.hrvBaselines = hrvBaselines;
  return [...panels.values()];
}

export function historyTrendDates(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  const span = (Date.parse(`${to}T00:00:00Z`) - start) / 86_400_000;
  return Array.from({ length: span + 1 }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

export function historyTrendValue(metric: HistoryMetricOption, value: number) {
  if (isSleepDuration(metric)) {
    if (metric.unit === "s") return value / 3600;
    if (metric.unit === "min") return value / 60;
  }
  return value;
}

export function historyTrendUnit(metric: HistoryMetricOption) {
  if (isSleepDuration(metric)) return "timer";
  const units: Record<string, string> = { bpm: "slag/min", score: "poeng", kilograms: "kg", steps: "skritt", "av 5": "skala 1–5" };
  return units[metric.unit] ?? metric.unit;
}

export function historyFormattedReading(metric: Metric) {
  const display = journalMetricDisplay(metric);
  return display.unit ? `${display.value} ${display.unit}` : display.value;
}
