import { describe, expect, it } from "vitest";
import type { Metric, SourceRef } from "../src/contracts";
import { buildContextInsights, type ContextObservation } from "../src/domain/context-analysis";

// Independent synthetic inputs; dates intentionally straddle the Oslo DST change.
const date = "2026-11-01";
const asOf = "2026-11-01T12:00:00Z";
const day = (offset: number) => new Date(Date.UTC(2026, 9, 1 + offset)).toISOString().slice(0, 10);
const source = (id: string): SourceRef => ({ provider: "demo", externalId: `synthetic:${id}`, knownAt: "2026-10-31T12:00:00Z" });
function sample(count = 21) {
  const contexts: ContextObservation[] = Array.from({ length: count }, (_, i) => ({ date: day(i), kind: "day", type: "factor", code: "exercise", label: "Trening", value: i < 7, source: source(`factor:${i}`) }));
  const metrics: Metric[] = contexts.flatMap((context, i) => [
    { date: context.date, code: "energy", label: "Energi", unit: "score", value: i < 7 ? 4 : 2, source: source(`energy:${i}`) },
    { date: day(i + 1), code: "sleep_duration", label: "Søvnlengde", unit: "s", value: i < 7 ? 28800 : 25200, source: source(`sleep:${i}`) },
  ]);
  return { contexts, metrics };
}
const relationships = (metrics: Metric[], contexts: ContextObservation[], evaluated = date, clock = asOf) => buildContextInsights(metrics, contexts, evaluated, clock).filter((insight) => insight.category === "possible_relationship");

describe("retrospective context comparisons", () => {
  it("pairs explicit yes/no with same-day energy and following night, with auditable medians and counts", () => {
    const { contexts, metrics } = sample();
    const insights = relationships(metrics, contexts);
    expect(insights).toHaveLength(2);
    const energy = insights.find((insight) => insight.metrics.some((metric) => metric.code === "energy"));
    const sleep = insights.find((insight) => insight.metrics.some((metric) => metric.code === "sleep_duration"));
    expect(energy?.metrics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "energy", value: 4, baseline: 2, delta: 2, unit: "score" })]));
    expect(sleep?.metrics).toEqual(expect.arrayContaining([expect.objectContaining({ code: "sleep_duration", value: 28800, baseline: 25200, delta: 3600, unit: "s" })]));
    expect(energy?.text).toContain("7 dager med eksplisitt ja og 14 dager med eksplisitt nei");
    expect(sleep?.text).toContain("natten til neste dag");
    expect(energy?.text).toContain("Andre forhold kan forklare forskjellen.");
    expect(energy?.sourceRefs).toHaveLength(42);
    expect(energy?.coverage).toBe(0.5);
  });

  it("requires 21 paired dates and 7 explicit observations in each group", () => {
    const { contexts, metrics } = sample();
    expect(relationships(metrics, contexts.slice(0, 20))).toEqual([]);
    expect(relationships(metrics, contexts.map((context, i) => ({ ...context, value: i < 6 })))).toEqual([]);
    expect(relationships(metrics, contexts.map((context, i) => ({ ...context, value: i < 7 ? true : null })))).toEqual([]);
    expect(relationships(metrics, contexts.map((context, i) => ({ ...context, value: i < 7 ? true : "nei" })))).toEqual([]);
    const insufficient = buildContextInsights(metrics, contexts.slice(0, 20), date, asOf);
    expect(insufficient.some((insight) => insight.category === "insufficient_data")).toBe(true);
  });

  it("does not mix units, duplicate dates, night factors, late knowledge or future observations", () => {
    const { contexts, metrics } = sample();
    expect(relationships(metrics.map((metric) => ({ ...metric, unit: metric.code === "energy" ? "ms" : "hours" })), contexts)).toEqual([]);
    expect(relationships([...metrics, ...metrics], [...contexts.slice(0, 20), ...contexts.slice(0, 20)])).toEqual([]);
    expect(relationships(metrics, contexts.map((context) => ({ ...context, kind: "night" })))).toEqual([]);
    expect(relationships(metrics, contexts.map((context, i) => i === 0 ? { ...context, source: { ...context.source, knownAt: "2026-11-02T00:00:00Z" } } : context))).toEqual([]);
    expect(buildContextInsights(metrics, contexts, "2026-11-02", asOf)).toEqual([]);
  });

  it("respects local midnight/DST and observed timestamps even with malformed early known-at", () => {
    const { contexts, metrics } = sample(21);
    const earlyContexts = contexts.map((context) => ({ ...context, source: { ...context.source, knownAt: "2026-10-01T00:00:00Z" } }));
    const earlyMetrics = metrics.map((metric) => ({ ...metric, source: { ...metric.source, knownAt: "2026-10-01T00:00:00Z" } }));
    expect(relationships(earlyMetrics, earlyContexts, "2026-10-22", "2026-10-21T22:30:00Z")).toHaveLength(2);
    expect(relationships(earlyMetrics, earlyContexts, "2026-10-22", "2026-10-21T21:30:00Z")).toEqual([]);
    expect(relationships(earlyMetrics, earlyContexts.map((context) => ({ ...context, observedAt: "2026-11-02T00:00:00Z" })))).toEqual([]);
  });

  it("uses the post-DST Oslo offset when admitting an evaluation date", () => {
    const { contexts, metrics } = sample(25);
    const earlyContexts = contexts.map((context) => ({ ...context, source: { ...context.source, knownAt: "2026-10-01T00:00:00Z" } }));
    const earlyMetrics = metrics.map((metric) => ({ ...metric, source: { ...metric.source, knownAt: "2026-10-01T00:00:00Z" } }));
    expect(relationships(earlyMetrics, earlyContexts, "2026-10-26", "2026-10-25T22:30:00Z")).toEqual([]);
    expect(relationships(earlyMetrics, earlyContexts, "2026-10-26", "2026-10-25T23:30:00Z")).toHaveLength(2);
  });

  it("compares only observed cloud extremes separately from experienced grey weather", () => {
    const { contexts, metrics } = sample();
    const weather: ContextObservation[] = contexts.map((context, i) => ({ ...context, type: "weather", code: "cloud_cover", label: "Skydekke", unit: "%", weatherType: "observed", value: i < 7 ? 90 : 10 }));
    expect(relationships(metrics, weather)).toHaveLength(2);
    expect(relationships(metrics, weather.map((context) => ({ ...context, weatherType: "forecast" })))).toEqual([]);
    expect(relationships(metrics, weather.map((context) => ({ ...context, unit: "octas" })))).toEqual([]);
    expect(relationships(metrics, weather.map((context, i) => ({ ...context, value: i < 7 ? 60 : context.value })))).toEqual([]);
    const both = relationships(metrics, [...weather, ...contexts.map((context) => ({ ...context, code: "gray_weather", label: "Opplevd gråvær" }))]);
    expect(both).toHaveLength(4);
    expect(new Set(both.map((insight) => insight.id)).size).toBe(4);
  });

  it("never lets a newer forecast mask observed weather or a null revision revive an earlier yes", () => {
    const { contexts, metrics } = sample();
    const observed: ContextObservation[] = contexts.map((context, i) => ({ ...context, type: "weather", code: "cloud_cover", unit: "%", weatherType: "observed", value: i < 7 ? 90 : 10 }));
    const forecasts = observed.map((context) => ({ ...context, weatherType: "forecast" as const, value: 50, source: { ...context.source, knownAt: "2026-11-01T00:00:00Z" } }));
    expect(relationships(metrics, [...observed, ...forecasts])).toHaveLength(2);
    const erased = { ...contexts[0], value: null, source: { ...contexts[0].source, knownAt: "2026-11-01T00:00:00Z" } };
    expect(relationships(metrics, [...contexts, erased])).toEqual([]);
  });

  it("pairs observed night weather with that night-to date and never with daytime energy", () => {
    const { contexts, metrics } = sample();
    const weather: ContextObservation[] = contexts.map((context, i) => ({ ...context, kind: "night", type: "weather", code: "cloud_cover", unit: "%", weatherType: "observed", value: i < 7 ? 90 : 10 }));
    const sameNight = metrics.map((metric) => metric.code === "sleep_duration" ? { ...metric, date: new Date(Date.parse(`${metric.date}T00:00:00Z`) - 86400000).toISOString().slice(0, 10) } : metric);
    const insights = relationships(sameNight, weather);
    expect(insights).toHaveLength(1);
    expect(insights[0].metrics[0]).toMatchObject({ code: "sleep_duration", value: 28800, baseline: 25200 });
    expect(insights[0].text).toContain("samme natt-til-dato");
  });

  it("suppresses relationships for negligible or identical median differences", () => {
    const { contexts, metrics } = sample();
    const close = metrics.map((metric) => ({ ...metric, value: metric.code === "energy" ? 3 : metric.value === 28800 ? 25600 : 25200 }));
    expect(relationships(close, contexts)).toEqual([]);
  });

  it("uses canonical sources without combining incompatible semantics and hashes revisions/order immutably", () => {
    const { contexts, metrics } = sample();
    const wrong = metrics.map((metric) => ({ ...metric, value: 999, source: { ...metric.source, provider: "sheet" as const } }));
    const garmin = metrics.map((metric) => ({ ...metric, source: { ...metric.source, provider: "garmin" as const } }));
    const before = JSON.stringify({ contexts, garmin });
    const first = relationships([...wrong, ...garmin], contexts);
    expect(first.find((insight) => insight.metrics[0].code === "sleep_duration")?.metrics[0].value).toBe(28800);
    expect(relationships([...garmin, ...wrong].reverse(), [...contexts].reverse()).map((insight) => insight.id)).toEqual(first.map((insight) => insight.id));
    const revised = contexts.map((context, i) => i === 0 ? { ...context, source: { ...context.source, knownAt: "2026-11-01T10:00:00Z" } } : context);
    expect(relationships([...wrong, ...garmin], revised)[0].id).not.toBe(first[0].id);
    expect(JSON.stringify({ contexts, garmin })).toBe(before);
  });

  it("bounds sparse candidates and describes supplied context without leaking private place names or symptom notes", () => {
    const { contexts, metrics } = sample();
    const sparse = Array.from({ length: 40 }, (_, i) => ({ ...contexts[0], code: `synthetic_${i}` }));
    expect(buildContextInsights(metrics, sparse, date, asOf)).toHaveLength(6);
    const supplied: ContextObservation[] = [
      { ...contexts[0], type: "place", code: "private-place-id", label: "PRIVATE PLACE NAME", value: "PRIVATE PLACE NAME" },
      { ...contexts[1], type: "symptom", code: "synthetic_symptom", label: "PRIVATE SYMPTOM NOTES", value: 2 },
      { ...contexts[2], type: "event", code: "synthetic_episode", label: "PRIVATE EVENT NOTES", value: true },
      { ...contexts[3], type: "sleep_quality", kind: "night", code: "sleep_quality", label: "Nattkvalitet", value: 4, unit: "score" },
    ];
    const described = buildContextInsights([], supplied, date, asOf);
    expect(described).toHaveLength(4);
    expect(described.every((insight) => insight.category === "observation")).toBe(true);
    expect(JSON.stringify(described.map(({ metrics: facts, text, title }) => ({ facts, text, title })))).not.toContain("PRIVATE");
    expect(described.flatMap((insight) => insight.sourceRefs)).toHaveLength(4);
  });
});
