import { describe, expect, it } from "vitest";
import type { Metric } from "../src/contracts";
import { buildInsights, computeBaseline, invalidationWindow, snapshotInputHash } from "../src/domain/analysis";
const metrics: Metric[] = Array.from({ length: 21 }, (_, i) => ({ code: "hrv_overnight", label: "HRV", value: i + 30, unit: "ms", date: `2026-10-${String(i + 1).padStart(2, "0")}`, source: { provider: "demo", externalId: `synthetic:${i}`, knownAt: "2026-10-22T10:00:00Z" } }));
describe("baseline math", () => {
  it("uses 21 distinct past dates, excludes future known-at and incompatible units", () => {
    const polluted = [...metrics, { ...metrics[0], value: 999, date: "2026-10-23" }, { ...metrics[0], value: 888, unit: "seconds" }, { ...metrics[0], date: "2026-09-30", source: { provider: "demo" as const, knownAt: "2026-10-24T00:00:00Z" } }];
    expect(computeBaseline(polluted, "hrv_overnight", "ms", "2026-10-23", "2026-10-23T10:00:00Z")).toMatchObject({ count: 21, median: 40, variation: 5, coverage: 0.5 });
    expect(computeBaseline(metrics.slice(0, 20), "hrv_overnight", "ms", "2026-10-23", "2026-10-23T10:00:00Z").median).toBeNull();
  });
  it("does not inflate coverage with duplicate source rows on a date", () => {
    const result = computeBaseline([...metrics, ...metrics], "hrv_overnight", "ms", "2026-10-23", "2026-10-23T10:00:00Z");
    expect(result.count).toBe(21);
    expect(result.gaps).toHaveLength(21);
  });
  it("never includes future local observations even if an invalid source says they were already known", () => {
    const future = Array.from({ length: 21 }, (_, i) => ({ ...metrics[0], date: `2026-11-${String(i + 1).padStart(2, "0")}` }));
    expect(computeBaseline(future, "hrv_overnight", "ms", "2026-11-23", "2026-10-23T10:00:00Z").count).toBe(0);
    expect(buildInsights(future, "2026-11-01", "2026-10-23T10:00:00Z")).toEqual([]);
  });
  it("prefers Garmin over comparable sheet imports and explicit overrides over Garmin", () => {
    const garmin = { ...metrics[0], value: 40, source: { provider: "garmin" as const, knownAt: "2026-10-22T10:00:00Z" } };
    const sheet = { ...metrics[0], value: 99, source: { provider: "sheet" as const, knownAt: "2026-10-23T08:00:00Z" } };
    expect(computeBaseline([garmin, sheet], "hrv_overnight", "ms", "2026-10-23", "2026-10-23T10:00:00Z").inputs[0].value).toBe(40);
    const override = { ...metrics[0], value: 42, quality: "explicit_override", source: { provider: "manual" as const, knownAt: "2026-10-22T10:00:00Z" } };
    expect(computeBaseline([garmin, sheet, override], "hrv_overnight", "ms", "2026-10-23", "2026-10-23T10:00:00Z").inputs[0].value).toBe(42);
  });
  it("produces factual fallback and changes input hash for backfill without order sensitivity", () => {
    expect(snapshotInputHash(metrics)).toBe(snapshotInputHash([...metrics].reverse()));
    expect(snapshotInputHash(metrics)).not.toBe(snapshotInputHash([{ ...metrics[0], value: 70 }, ...metrics.slice(1)]));
    const current: Metric = { ...metrics[0], date: "2026-10-23", value: 45 };
    const insight = buildInsights([...metrics, current], "2026-10-23", "2026-10-23T10:00:00Z")[0];
    expect(insight).toMatchObject({ category: "observation", aiGenerated: false, coverage: 0.5 });
    expect(insight.text).toContain("40");
    expect(invalidationWindow("2026-10-01")).toEqual({ from: "2026-10-01", through: "2026-11-12" });
  });
});
