import { describe, expect, it } from "vitest";
import type { DayView, Metric } from "../src/contracts";
import { historyDefaultMetrics, historyMetricOptions, historyTrendDates, historyTrendPanels, historyTrendValue } from "../src/lib/history-chart";

const day = (date: string, kind: DayView["kind"], metrics: Metric[]): DayView =>
  ({ date, kind, metrics, entry: null, sleep: null, weather: null, events: [], activities: [] });
const date = "2026-10-25";
const metric = (code: string, value: number | null, unit = "ms"): Metric =>
  ({ date, code, label: code, value, unit, source: { provider: "garmin" } });

describe("history trends", () => {
  it("compares overnight HRV and the seven-day average without merging legacy HRV", () => {
    const days = [day(date, "night", [metric("hrv_overnight", 42), metric("hrv_7day", 44)]), day(date, "day", [metric("hrv", 61)])];
    const options = historyMetricOptions(days);
    expect(historyDefaultMetrics(options, ["hrv_overnight", "hrv_7day"])).toEqual(["hrv_overnight:ms", "hrv_7day:ms"]);
    const panels = historyTrendPanels(days, options, options.map(([key]) => key));
    expect(panels.map(panel => panel.title)).toEqual(["Pulsvariasjon (HRV)", "HRV (eldre serie)"]);
    expect(panels[0].series.map(series => series.readings.get(date)?.value)).toEqual([42, 44]);
    expect(panels[1].series[0].readings.get(date)?.value).toBe(61);
  });

  it("preserves day and night scope and distinct units and leaves missing dates empty", () => {
    const days = [day(date, "day", [metric("hrv", 60), metric("hrv", 56, "other")]), day(date, "night", [metric("hrv", 42)]),
      day("2026-10-26", "night", [{ ...metric("hrv", null), date: "2026-10-26" }])];
    const options = historyMetricOptions(days);
    const panels = historyTrendPanels(days, options, options.map(([key]) => key));
    expect(panels.map(panel => panel.metric.unit)).toEqual(["ms", "other"]);
    expect(panels[0].series.map(series => series.readings.get(date)?.value)).toEqual([60, 42]);
    expect(panels[0].series.every(series => !series.readings.has("2026-10-26"))).toBe(true);
    expect(historyTrendDates("2026-10-24", "2026-10-26")).toEqual(["2026-10-24", date, "2026-10-26"]);
  });

  it("converts measured sleep duration only for the axis and retains zero as an observation", () => {
    const days = [day(date, "night", [metric("sleep_duration", 3600, "s"), metric("sleep_score", 0, "score"), metric("null", null)])];
    const options = historyMetricOptions(days);
    expect(options).toHaveLength(2);
    expect(historyTrendValue(options[0][1], 3600)).toBe(1);
    expect(historyTrendPanels(days, options, ["sleep_score:score"])[0].series[0].readings.get(date)?.value).toBe(0);
  });
});
