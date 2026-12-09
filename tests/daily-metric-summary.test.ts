import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DailyMetricSummary } from "../src/components/daily-metric-summary";
import { DayMeasurements, SleepView } from "../src/components/journal-measurements";

describe("shared daily metric presentation", () => {
  it("keeps labels, units and source visible in the diary summary", () => {
    const metrics = [{ code: "hrv_overnight", label: "HRV", value: 42, unit: "ms", date: "2026-10-20", source: { provider: "garmin" as const } }];
    const html = renderToStaticMarkup(createElement(DailyMetricSummary, { metrics }));
    expect(html).toContain("HRV gjennom natten"); expect(html).toContain("42"); expect(html).toContain("ms"); expect(html).toContain("Garmin");
    expect(html).toContain("Hvilepuls"); expect(html).toContain("Ingen måling");
    expect(html).not.toContain("<button"); expect(html).not.toContain("<a ");
  });
  it("keeps sleep measurement icons and leaves the source in the compact diary summary", () => {
    const metrics = [
      { code: "hrv_overnight", label: "HRV", value: 42, unit: "ms", date: "2026-10-20", source: { provider: "garmin" as const } },
      { code: "resting_hr", label: "Hvilepuls", value: 55, unit: "bpm", date: "2026-10-20", source: { provider: "garmin" as const } },
      { code: "body_battery_morning", label: "Body Battery", value: 70, unit: "score", date: "2026-10-20", source: { provider: "garmin" as const } },
    ];
    const html = renderToStaticMarkup(createElement(SleepView, { sleep: null, metrics }));
    expect(html).not.toContain("Garmin");
    for (const icon of ["activity", "heart", "battery-medium"]) expect(html).toContain(`lucide-${icon}`);
    const compactHtml = renderToStaticMarkup(createElement(DailyMetricSummary, { metrics }));
    expect(compactHtml.match(/Garmin/g)).toHaveLength(1);
    for (const markup of [html, compactHtml]) {
      expect(markup).toContain("slag/min"); expect(markup).toContain("poeng");
    }
    expect(metrics[1].unit).toBe("bpm"); expect(metrics[2].unit).toBe("score");
  });
  it("retains the source per reading when provenance differs", () => {
    const metrics = [
      { code: "hrv_overnight", label: "HRV", value: 42, unit: "ms", date: "2026-10-20", source: { provider: "garmin" as const } },
      { code: "resting_hr", label: "Hvilepuls", value: 55, unit: "bpm", date: "2026-10-20", source: { provider: "manual" as const } },
    ];
    const html = renderToStaticMarkup(createElement(DailyMetricSummary, { metrics }));
    expect(html).toMatch(/<dt>HRV gjennom natten<\/dt>[\s\S]*?Garmin/);
    expect(html).toMatch(/<dt>Hvilepuls<\/dt>[\s\S]*?Egenregistrert/);
  });
  it("preserves source-local sleep times and distinguishes absent sleep phases from zero", () => {
    const source = { provider: "garmin" as const }, date = "2026-10-25";
    const sleep = { id: "synthetic-sleep", nightDate: date, startAt: "2026-10-24T21:30:00Z", endAt: "2026-10-25T06:30:00Z", durationSeconds: 28800, score: 76, awakeSeconds: 0, timeZone: "Europe/Oslo", restlessness: "FAIR" as const, source };
    const metrics = [
      { code: "body_battery_charged", label: "Døgnlading", value: 99, unit: "score", date, source },
      { code: "body_battery_current", label: "Siste", value: 98, unit: "score", date, source },
      { code: "stress_overnight", label: "Stress", value: 0, unit: "score", date, source },
    ];
    const html = renderToStaticMarkup(createElement(SleepView, { sleep, metrics, timeZone: "UTC" }));
    expect(html).toContain("23:30"); expect(html).toContain("07:30"); expect(html).toContain("0 t 0 min");
    expect(html).toContain('aria-label="Søvnperioden"');
    expect(html).toContain('data-slot="chart"');
    expect(html).toMatch(/<dt>Dyp søvn<\/dt><dd><span[^>]*>Mangler/);
    expect(html).toMatch(/<dt>Våken<\/dt><dd>0 t 0 min/);
    expect(html).toContain("76"); expect(html).toContain("0<small> poeng");
    expect(html).toContain(">Middels</span>"); expect(html).not.toContain("Vurdering");
    expect(html).not.toMatch(/>(98|99)<small>/);
  });
  it("shows day HRV only if measured separately and labels the partial day", () => {
    const date = "2026-10-20", source = { provider: "garmin" as const };
    const metrics = [
      { code: "hrv_overnight", label: "HRV", value: 99, unit: "ms", date, source },
      { code: "hrv_7day", label: "HRV uke", value: 98, unit: "ms", date, source },
      { code: "heart_rate_daily_average", label: "Snittpuls", value: 73, unit: "bpm", date, source, quality: "calculated" },
    ];
    const html = renderToStaticMarkup(createElement(DayMeasurements, { metrics, date, today: true }));
    expect(html).toContain("Hittil i dag"); expect(html).not.toContain("HRV-snitt for dagen"); expect(html).not.toContain("Beregnet");
    expect(html).toContain("73<small> slag/min");
    expect(html).toContain("HRV-snitt siste 7 netter");
    expect(html).toMatch(/>98 <small>ms<\/small>/);
    expect(html).not.toMatch(/>99 ?<small>/);
    const explicitHrv = { code: "hrv_daily_average", label: "HRV", value: 45, unit: "ms", date, source };
    const withExplicitHrv = renderToStaticMarkup(createElement(DayMeasurements, { metrics: [...metrics, explicitHrv], date, today: false }));
    expect(withExplicitHrv).toContain("HRV-snitt for dagen");
    expect(withExplicitHrv).toContain("45<small> ms");
  });
  it("uses 0–100 Body Battery meters for wake level and overnight charge, including a measured zero", () => {
    const date = "2026-10-20", source = { provider: "garmin" as const };
    const wake = { code: "body_battery_morning", label: "Oppvåkning", value: 46, unit: "score", date, source };
    const charge = { code: "body_battery_overnight_charged", label: "Nattlading", value: 0, unit: "score", date, source };
    const html = renderToStaticMarkup(createElement(SleepView, { sleep: null, metrics: [wake, charge] }));
    expect(html).toMatch(/<meter[^>]+min="0" max="100" value="46" aria-label="Body Battery ved oppvåkning"/);
    expect(html).toMatch(/<meter[^>]+min="0" max="100" value="0" aria-label="Body Battery ladet i søvn"/);
    expect(html).toContain('aria-valuetext="0 av 100 poeng"');
    const missing = renderToStaticMarkup(createElement(SleepView, { sleep: null, metrics: [wake, { ...charge, value: null }] }));
    expect(missing.match(/<meter/g)).toHaveLength(1);
    expect(missing).toMatch(/Body Battery ladet i søvn[^]*?<dd><span[^>]*>Mangler<\/span>/);
  });
  it("keeps Garmin's rolling HRV status alongside the actual personal range on that date", () => {
    const date = "2026-10-20", source = { provider: "garmin" as const };
    const hrv = { code: "hrv_7day", label: "HRV uke", value: 54, unit: "ms", date, source };
    const html = renderToStaticMarkup(createElement(DayMeasurements, {
      metrics: [hrv], date, today: false, garminHrv: { status: "BALANCED", baseline: { lower: 40, upper: 70 } },
    }));
    expect(html).toContain('data-garmin-status="BALANCED"');
    expect(html).toContain(">Garmin · Balansert</span>");
    expect(html).toContain(">40–70 ms</strong>");
    expect(html).toContain(">Innenfor normalområdet</p>");
    const poor = renderToStaticMarkup(createElement(DayMeasurements, {
      metrics: [hrv], date, today: false, garminHrv: { status: "POOR", baseline: null },
    }));
    expect(poor).toContain(">Garmin · Dårlig</span>");
    expect(poor).not.toContain("Personlig normalområde");
    const missingStatus = renderToStaticMarkup(createElement(DayMeasurements, { metrics: [hrv], date, today: false }));
    expect(missingStatus).toContain("HRV-snitt siste 7 netter");
    expect(missingStatus).not.toContain("data-garmin-status");
    const otherDatesAndSources = renderToStaticMarkup(createElement(DayMeasurements, {
      metrics: [{ ...hrv, date: "2026-10-19" }, { ...hrv, source: { provider: "sheet" } }], date, today: false,
    }));
    expect(otherDatesAndSources).not.toContain("HRV-snitt siste 7 netter");
  });
});
