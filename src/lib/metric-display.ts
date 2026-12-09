import type { Metric } from "@/contracts";

export function isSleepDuration(metric: Pick<Metric, "code">) {
  return ["sleep_duration", "sleep", "sleep_duration_hours"].includes(metric.code);
}
export function metricDisplay(metric: Metric): { value: string; unit: string } {
  if (metric.value === null) return { value: "Mangler", unit: "" };
  if (isSleepDuration(metric) && ["s", "min", "h", "hours"].includes(metric.unit)) {
    const minutes = Math.round(metric.value * (metric.unit === "s" ? 1 / 60 : metric.unit === "min" ? 1 : 60));
    return { value: `${Math.floor(minutes / 60)} t ${minutes % 60} min`, unit: "" };
  }
  return { value: metric.value.toLocaleString("nb-NO", { maximumFractionDigits: 1 }), unit: metric.unit === "kilograms" ? "kg" : metric.unit };
}
export function qualityLabel(value: string) {
  if (value === "calculated") return "Beregnet";
  return ({ good: "Godt grunnlag", complete: "Komplett", observed: "Målt", imported: "Importert", partial: "Delvis grunnlag", missing: "Mangler", missing_or_invalid: "Måling mangler eller kan ikke brukes", insufficient: "For lite grunnlag", estimated: "Anslått", unparsed: "Kunne ikke tolkes", unknown: "Ukjent kvalitet" } as Record<string, string>)[value] ?? "Begrenset grunnlag";
}

export function journalMetricDisplay(metric?: Metric): { value: string; unit: string } {
  if (!metric) return { value: "Mangler", unit: "" };
  const display = metricDisplay(metric);
  const localizedUnits: Record<string, string> = { bpm: "slag/min", score: "poeng", steps: "skritt", count: "" };
  return { value: display.value, unit: localizedUnits[display.unit] ?? display.unit };
}
