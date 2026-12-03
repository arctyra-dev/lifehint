import type { EntryKind, Insight, Metric, SourceRef } from "../contracts";
import { validDate } from "../integrations/types";
import { snapshotInputHash } from "./analysis";

export interface ContextObservation {
  date: string;
  kind: EntryKind;
  type: "factor" | "symptom" | "event" | "sleep_quality" | "place" | "weather";
  code: string;
  label: string;
  value: boolean | number | string | null;
  source: SourceRef;
  unit?: string;
  coverage?: number;
  weatherType?: "observed" | "forecast" | "manual";
  observedAt?: string;
}

type Sourced = { source: SourceRef; quality?: string };
type Pair = { context: ContextObservation; metric: Metric; present: boolean };
const sourcePriority: Record<string, number> = { manual: 0, garmin: 1, sheet: 2, prototype: 3, demo: 4, frost: 5, met: 6 };
const offsetDate = (date: string, offset: number) => new Date(Date.parse(`${date}T00:00:00Z`) + offset * 86400000).toISOString().slice(0, 10);
const stamp = (row: Sourced) => Date.parse(row.source.knownAt ?? row.source.importedAt ?? "");
const known = (row: Sourced, clock: number) => Number.isFinite(stamp(row)) && stamp(row) <= clock;
function compareSources(a: Sourced, b: Sourced): number {
  const priority = (row: Sourced) => row.quality === "explicit_override" ? -1 : (sourcePriority[row.source.provider] ?? 10);
  return priority(a) - priority(b) || stamp(b) - stamp(a) || snapshotInputHash([a]).localeCompare(snapshotInputHash([b]));
}
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}
function localDate(asOf: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(asOf));
  const part = (type: string) => parts.find((item) => item.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function makeInsight(key: string, date: string, asOf: string, title: string, text: string, category: Insight["category"], metrics: Metric[], inputs: (Metric | ContextObservation)[], coverage: number): Insight {
  return {
    id: `context:${date}:${key}:${snapshotInputHash(inputs).slice(0, 16)}`, date, title, text, category, metrics,
    sourceRefs: inputs.map((input) => ({ ...input.source })), coverage, generatedAt: asOf, version: 1, superseded: false, aiGenerated: false,
  };
}
function countMetric(code: string, label: string, value: number, date: string, source: SourceRef): Metric {
  return { code, label, value, unit: "dager", date, source: { ...source } };
}

function compareContext(rows: ContextObservation[], outcome: "energy" | "sleep_duration", outcomes: Map<string, Metric>, date: string, asOf: string): Insight {
  const weather = rows[0].type === "weather";
  const nightWeather = weather && rows[0].kind === "night";
  const pairs: Pair[] = [];
  for (const context of rows) {
    const present = weather ? typeof context.value === "number" && context.value >= 75 ? true : typeof context.value === "number" && context.value <= 25 ? false : null : typeof context.value === "boolean" ? context.value : null;
    const outcomeDate = outcome === "energy" || nightWeather ? context.date : offsetDate(context.date, 1);
    const metric = outcomes.get(`${outcome}:${outcomeDate}`);
    if (present !== null && metric) pairs.push({ context, metric, present });
  }
  const yes = pairs.filter((pair) => pair.present);
  const no = pairs.filter((pair) => !pair.present);
  const sufficient = pairs.length >= 21 && yes.length >= 7 && no.length >= 7;
  const key = `${weather ? `observed_cloud_cover:${rows[0].kind}` : `factor:${rows[0].code}:${rows[0].unit ?? ""}`}:${outcome}`;
  const label = weather ? "Målt skydekke" : rows[0].label.slice(0, 120);
  const outcomeLabel = outcome === "energy" ? "Energi samme dag" : nightWeather ? "Søvnlengde på samme natt-til-dato" : "Søvnlengde natten til neste dag";
  const source = rows[0].source;
  const coverage = pairs.length / 42;
  const yesLabel = weather ? "dager med minst 75 % målt skydekke" : "dager med eksplisitt ja";
  const noLabel = weather ? "dager med høyst 25 % målt skydekke" : "dager med eksplisitt nei";
  const counts = [
    countMetric(`${key}:group_yes_days`, `${label}: ${yesLabel}`, yes.length, date, source),
    countMetric(`${key}:group_no_days`, `${label}: ${noLabel}`, no.length, date, source),
    countMetric(`${key}:paired_days`, "Dager med både kontekst og sammenlignbar måling", pairs.length, date, source),
    countMetric(`${key}:minimum_group_days`, "Minstekrav i hver gruppe", 7, date, source),
      { ...countMetric(`${key}:input_records`, "Antall parede datapunkter: én kontekst og én måling per dag", pairs.length * 2, date, source), unit: "datapunkter" },
  ];
  if (weather) counts.push({ code: `${key}:cloud_extremes`, label: "Grenser for målt skydekke", value: 75, baseline: 25, unit: "%", date, source: { ...source } });
  const groupText = `${yes.length} ${yesLabel} og ${no.length} ${noLabel}`;
    const windowText = `De foregående 42 kontekstdagene: ${pairs.length} dager med både kontekst og sammenlignbar måling; ${groupText}. Parene inneholder ${pairs.length * 2} datapunkter: én kontekst og én måling per dag. Begge kan komme fra samme registrering.`;
  const pairedInputs = pairs.flatMap((pair) => [pair.context, pair.metric]);
  if (!sufficient) {
    // Unpaired contexts also explain why a candidate could not be compared.
    const unpairedContexts = rows.filter((row) => !pairs.some((pair) => pair.context === row));
    return makeInsight(key, date, asOf, `${label} og ${outcomeLabel.toLocaleLowerCase("nb-NO")}`, `${windowText} Minst 21 parede dager og minst 7 i hver gruppe trengs. Manglende registrering regnes ikke som nei.`, "insufficient_data", counts, [...pairedInputs, ...unpairedContexts], coverage);
  }
  const yesMedian = median(yes.map((pair) => pair.metric.value as number));
  const noMedian = median(no.map((pair) => pair.metric.value as number));
  const delta = yesMedian - noMedian;
  const unit = outcome === "energy" ? "score" : "s";
  const relationship = Math.abs(delta) >= (outcome === "energy" ? 0.5 : 900);
  const facts: Metric[] = [{ code: outcome, label: `${outcomeLabel}, kontekst ${label}: median i ja-gruppen, referanse i nei-gruppen`, value: yesMedian, baseline: noMedian, delta, unit, date, source: { ...source }, coverage }, ...counts];
  const text = `${windowText} ${outcomeLabel}: median ${yesMedian} ${unit} i ${weather ? "gruppen med mye skyer" : "ja-gruppen"} og ${noMedian} ${unit} i ${weather ? "gruppen med lite skyer" : "nei-gruppen"}; forskjell ${delta} ${unit}. ${relationship ? "Dette er en mulig sammenheng, ikke en årsaksforklaring." : "Medianene viser ingen tydelig forskjell etter denne sammenligningsregelen."} Andre forhold kan forklare forskjellen.`;
  return makeInsight(key, date, asOf, `${label} og ${outcomeLabel.toLocaleLowerCase("nb-NO")}`, text, relationship ? "possible_relationship" : "observation", facts, pairedInputs, coverage);
}

/**
 * Retrospective comparisons use context dates [date-42,date-1]. Sleep is the
 * night ending on the following date; day energy belongs to the context date.
 * Observed night weather instead belongs to sleep on that same night-to date.
 * Callers supply historical source versions available at asOf, never forecasts
 * disguised as observations. Returned summaries contain no place names or notes.
 */
export function buildContextInsights(metrics: readonly Metric[], contexts: readonly ContextObservation[], date: string, asOf: string, timeZone = "Europe/Oslo"): Insight[] {
  validDate(date);
  const clock = Date.parse(asOf);
  if (!Number.isFinite(clock)) throw new Error("Invalid as-of timestamp");
  const clockDate = localDate(asOf, timeZone);
  if (date > clockDate) return [];
  const from = offsetDate(date, -42);
  const outcomes = new Map<string, Metric>();
  const candidates = metrics.filter((metric) => known(metric, clock) && metric.date >= from && metric.date <= date && metric.date <= clockDate && metric.value !== null && Number.isFinite(metric.value) && (
    metric.code === "energy" && metric.unit === "score" && metric.value >= 1 && metric.value <= 5 ||
    metric.code === "sleep_duration" && metric.unit === "s" && metric.value >= 0
  ));
  for (const metric of candidates.sort(compareSources)) {
    const key = `${metric.code}:${metric.date}`;
    if (!outcomes.has(key)) outcomes.set(key, metric);
  }
  const selected = new Map<string, ContextObservation>();
  for (const context of contexts.filter((row) => (row.type !== "weather" || row.weatherType === "observed") && known(row, clock) && row.date >= from && row.date <= date && row.date <= clockDate && (!row.observedAt || Number.isFinite(Date.parse(row.observedAt)) && Date.parse(row.observedAt) <= clock)).sort(compareSources)) {
    const key = JSON.stringify([context.date, context.kind, context.type, context.code, context.unit ?? ""]);
    if (!selected.has(key)) selected.set(key, context);
  }
  const visible = [...selected.values()].sort((a, b) => a.date.localeCompare(b.date) || snapshotInputHash([a]).localeCompare(snapshotInputHash([b])));
  const groups = new Map<string, ContextObservation[]>();
  for (const row of visible) {
    if (row.date === date) continue;
    const factor = row.type === "factor" && row.kind === "day";
    const weather = row.type === "weather" && row.weatherType === "observed" && row.code === "cloud_cover" && row.unit === "%" && typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 0 && row.value <= 100 && (row.coverage === undefined || row.coverage > 0 && row.coverage <= 1);
    if (!factor && !weather) continue;
    const key = JSON.stringify([row.type, row.kind, row.code, row.unit ?? ""]);
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  const comparisons = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, rows]) => {
    const codes: ("energy" | "sleep_duration")[] = rows[0].kind === "night" ? ["sleep_duration"] : ["energy", "sleep_duration"];
    return codes.map((outcome) => compareContext(rows, outcome, outcomes, date, asOf));
  });
  const descriptions: Insight[] = [];
  for (const type of ["symptom", "event", "sleep_quality", "place"] as const) {
    const rows = visible.filter((row) => row.type === type && row.value !== null && row.value !== false && (type !== "sleep_quality" || row.kind === "night"));
    if (!rows.length) continue;
    const days = new Set(rows.map((row) => row.date)).size;
    const label = { symptom: "Selvrapporterte symptomer", event: "Registrerte aktive hendelser", sleep_quality: "Selvrapportert nattkvalitet", place: "Kjent stedskontekst" }[type];
    const facts = [countMetric(`context:${type}:days`, label, days, date, rows[0].source)];
    let text = `${label} er registrert på ${days} ulike datoer i perioden fra ${from} til ${date}. Antallet gjelder registrerte datoer; manglende registrering sier ikke at konteksten var fraværende.`;
    if (type === "sleep_quality") {
      const scores = rows.filter((row) => row.unit === "score" && typeof row.value === "number" && Number.isFinite(row.value) && row.value >= 1 && row.value <= 5);
      if (scores.length) {
        const center = median(scores.map((row) => row.value as number));
        facts.push({ code: "context:sleep_quality:median", label: "Median av registrert nattkvalitet på oppgitt skala", value: center, unit: "score", date, source: { ...scores[0].source } });
        text += ` Median for oppgitt nattkvalitet er ${center} score.`;
      }
    }
    descriptions.push(makeInsight(`description:${type}`, date, asOf, label, text, "observation", facts, rows, days / 43));
  }
  // Useful comparisons and supplied context take precedence over sparse candidates.
  return [...comparisons.filter((insight) => insight.category !== "insufficient_data"), ...descriptions, ...comparisons.filter((insight) => insight.category === "insufficient_data")].slice(0, 6);
}
