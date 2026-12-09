import { describe, expect, it } from "vitest";
import { buildEveningInsights } from "../src/domain/evening-insights";
import { dateOffset } from "../src/worker/policy";

const through = "2026-11-01";
const night = (date: string, sleepStartMinute = 23 * 60) => ({
  date, sleepStartMinute, sleepSeconds: 7 * 3600, hrv: 48, energy: null, quality: null, alcohol: null,
});

describe("evening insights with synthetic nights", () => {
  it("compares earlier and later recorded sleep across midnight and multiple weeks", () => {
    const inputs = Array.from({ length: 28 }, (_, index) => ({
      ...night(dateOffset(through, index - 27), index % 2 === 0 ? 23 * 60 : 60),
      hrv: index % 2 === 0 ? 52 : 44,
      sleepSeconds: (index % 2 === 0 ? 8 : 7) * 3600,
    }));
    const result = buildEveningInsights(inputs, through);
    expect(result.bedtime).toMatchObject({
      referenceMinute: 0,
      sleep: { earlier: { count: 14, median: 28800 }, later: { count: 14, median: 25200 }, pattern: true },
      hrv: { earlier: { count: 14, median: 52 }, later: { count: 14, median: 44 }, pattern: true },
    });
  });

  it("reports sparse pairs without inventing energy, alcohol controls or future evidence", () => {
    const result = buildEveningInsights([
      { ...night(through), energy: 2, quality: 4, alcohol: true },
      night(dateOffset(through, -1)),
      { ...night(dateOffset(through, 1)), energy: 4, alcohol: false },
    ], through);
    expect(result.form).toMatchObject({ sleepPairs: 1, hrvPairs: 1, qualityPairs: 1, sleep: null });
    expect(result.alcohol).toMatchObject({ withHrv: 1, withoutHrv: 0, withFullChain: 1, withoutFullChain: 0, hrv: null });
    expect(result.bedtime.hrv).toBeNull();
  });

  it("shows descriptive medians when the gap disappears after holding out a week", () => {
    const inputs = Array.from({ length: 28 }, (_, index) => ({
      ...night(dateOffset(through, index - 27), index % 2 === 0 ? 23 * 60 : 60),
      hrv: index % 2 === 1 ? 48 : index < 18 ? 56 : 40,
    }));
    const result = buildEveningInsights(inputs, through);
    expect(result.bedtime.hrv).toMatchObject({ earlier: { median: 56 }, later: { median: 48 }, pattern: false });
  });

  it("does not promote a gap when early and late nights come from different parts of the week", () => {
    const inputs = Array.from({ length: 56 }, (_, index) => {
      const date = dateOffset(through, index - 55);
      const weekend = [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay());
      return { ...night(date, weekend ? 60 : index % 2 === 0 ? 23 * 60 : 30), hrv: weekend ? 40 : 55 };
    });
    expect(buildEveningInsights(inputs, through).bedtime.hrv).toMatchObject({ pattern: false });
  });
});
