import type { Metric } from "@/contracts";

export type DailyMetricKey = "nightHrv" | "restingHr" | "bodyBattery";
export interface DailyMetricReading { key: DailyMetricKey; label: string; metric?: Metric }
const bodyBatteryLabels: Record<string, string> = {
  body_battery_morning: "Body Battery ved oppvåkning", body_battery_wake: "Body Battery ved oppvåkning",
  body_battery_current: "Siste Body Battery", body_battery_high: "Høyeste Body Battery", body_battery_max: "Høyeste Body Battery",
  body_battery: "Body Battery", sheet_body_battery: "Body Battery · tidspunkt ukjent",
};
export function pickDailyMetric(metrics: readonly Metric[], codes: readonly string[]) {
  const candidates = codes.flatMap(code => metrics.filter(metric => metric.code === code));
  return candidates.find(metric => metric.value !== null) ?? candidates[0];
}
/** Rolling HRV and charged Body Battery are different measurements, never aliases. */
export function dailyMetricReadings(metrics: readonly Metric[]): DailyMetricReading[] {
  const battery = pickDailyMetric(metrics, Object.keys(bodyBatteryLabels));
  return [
    { key: "nightHrv", label: "HRV gjennom natten", metric: pickDailyMetric(metrics, ["hrv_overnight", "overnight_hrv"]) },
    { key: "restingHr", label: "Hvilepuls", metric: pickDailyMetric(metrics, ["resting_hr", "resting_heart_rate", "rhr"]) },
    { key: "bodyBattery", label: battery ? bodyBatteryLabels[battery.code] : "Body Battery", metric: battery },
  ];
}
