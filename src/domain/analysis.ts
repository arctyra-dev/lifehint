import { createHash } from "node:crypto";
import type { Insight, Metric } from "../contracts";
import { validDate } from "../integrations/types";

export interface Baseline { median: number | null; variation: number | null; count: number; coverage: number; gaps: string[]; inputs: Metric[] }
const dayOffset = (date: string, offset: number) => new Date(Date.parse(`${validDate(date)}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
const median = (values: number[]) => { const sorted = [...values].sort((a, b) => a - b); const mid = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2; };
function knownAt(metric: Metric) { return metric.source.knownAt ?? metric.source.importedAt; }
function known(metric: Metric, at: string) { const stamp = knownAt(metric); return !!stamp && Number.isFinite(Date.parse(stamp)) && Date.parse(stamp) <= Date.parse(at); }
function clockLocalDate(at: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(at));
  return `${parts.find((p) => p.type === "year")!.value}-${parts.find((p) => p.type === "month")!.value}-${parts.find((p) => p.type === "day")!.value}`;
}
const priority = (metric: Metric) => metric.quality === "explicit_override" ? 3 : metric.source.provider === "garmin" ? 2 : metric.source.provider === "sheet" ? 1 : 0;
const compareInputs = (a: Metric, b: Metric) => priority(a) - priority(b) || (knownAt(a) ?? "").localeCompare(knownAt(b) ?? "") || (a.source.externalId ?? "").localeCompare(b.source.externalId ?? "");
/** Median absolute deviation; one comparable latest-known observation per date. */
export function computeBaseline(metrics: Metric[], code: string, unit: string, date: string, asOf: string, timeZone = "Europe/Oslo"): Baseline {
  validDate(date); if (!Number.isFinite(Date.parse(asOf))) throw new Error("Invalid as-of timestamp");
  const clockDate = clockLocalDate(asOf, timeZone);
  const days = Array.from({ length: 42 }, (_, index) => dayOffset(date, index - 42));
  const candidates = metrics.filter((m) => m.code === code && m.unit === unit && m.value !== null && Number.isFinite(m.value) && days.includes(m.date) && m.date <= clockDate && known(m, asOf));
  const byDate = new Map<string, Metric>();
  for (const metric of candidates.sort(compareInputs)) byDate.set(metric.date, metric);
  const inputs = [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const values = inputs.map((m) => m.value!); const center = values.length >= 21 ? median(values) : null;
  return { median: center, variation: center === null ? null : median(values.map((value) => Math.abs(value - center))), count: values.length, coverage: values.length / 42, gaps: days.filter((day) => !byDate.has(day)), inputs };
}
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
/** Hash actual normalized inputs (including knowledge timestamps and source revisions). */
export function snapshotInputHash(inputs: unknown[]): string {
  const rows = inputs.map((input) => JSON.stringify(canonical(input))).sort();
  return createHash("sha256").update(JSON.stringify({ version: 1, rows })).digest("hex");
}
export function invalidationWindow(changedDate: string): { from: string; through: string } { return { from: validDate(changedDate), through: dayOffset(changedDate, 42) }; }
/** Weather experience and measured cloud fraction must have distinct metric codes/units. */
export function buildInsights(metrics: Metric[], date: string, generatedAt: string, timeZone = "Europe/Oslo"): Insight[] {
  validDate(date);
  if (date > clockLocalDate(generatedAt, timeZone)) return [];
  const current = metrics.filter((m) => m.date === date && m.value !== null && Number.isFinite(m.value) && known(m, generatedAt)).sort(compareInputs);
  const unique = new Map(current.map((m) => [`${m.code}:${m.unit}`, m]));
  return [...unique.values()].map((metric) => {
    const baseline = computeBaseline(metrics, metric.code, metric.unit, date, generatedAt, timeZone);
    const sufficient = baseline.median !== null;
    const enriched = { ...metric, baseline: baseline.median, delta: sufficient ? metric.value! - baseline.median! : null, coverage: baseline.coverage };
    const inputHash = snapshotInputHash([enriched, ...baseline.inputs]);
    return { id: `insight:${date}:${metric.code}:${inputHash.slice(0, 16)}`, date, title: metric.label, text: sufficient ? `${metric.label} er ${metric.value} ${metric.unit}. Medianen de foregående 42 dagene er ${baseline.median} ${metric.unit}, basert på ${baseline.count} dager. Dette er en observasjon, og sier ikke hva som er årsaken.` : `${metric.label}: ${baseline.count} gyldige dager av 42. Minst 21 dager trengs for sammenligning.`, category: sufficient ? "observation" : "insufficient_data", metrics: [enriched], sourceRefs: [metric.source, ...baseline.inputs.map((m) => m.source)], coverage: baseline.coverage, generatedAt, version: 1, superseded: false, aiGenerated: false };
  });
}
