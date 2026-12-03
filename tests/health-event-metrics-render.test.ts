import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { EventMetricsView } from "../src/domain/event-metrics";
import { EventMetricsData } from "../src/components/health-event-metrics";

// Independent synthetic fixture, never copied from private observations.
const data: EventMetricsView = { eventId: "synthetic-event", provider: "garmin" as const, timeZone: "Europe/Oslo", eventInterval: { from: "2026-01-01", to: "2026-01-03" }, displayedInterval: { from: "2026-01-01", to: "2026-01-03" }, endUnknown: false, previousFrom: null, nextFrom: null, series: [
  { code: "stress", label: "Stress", unit: "score", observedDays: 2, points: [{ date: "2026-01-01", value: 0 }, { date: "2026-01-02", value: null }, { date: "2026-01-03", value: 42 }] },
  { code: "sleep_duration", label: "Søvnlengde", unit: "s", observedDays: 1, points: [{ date: "2026-01-01", value: 27000 }, { date: "2026-01-02", value: null }, { date: "2026-01-03", value: null }] },
] };
function render(value = data) { return renderToStaticMarkup(createElement(EventMetricsData, { data: value })); }
describe("event Garmin measurement presentation", () => {
  it("provides separate metric charts and date/value tables, preserves zero and marks missing", () => {
    const html = render();
    expect(html).toContain("Stress"); expect(html).toContain("Søvnlengde");
    expect(html).toContain("0 poeng"); expect(html).toContain("Mangler"); expect(html).toContain("7 t 30 min");
    expect(html).toContain("Vis verdier for Stress"); expect(html).toContain("2026-01-02");
    expect(html).toContain("2 av 3 dager"); expect(html).toContain("Garmin");
    expect((html.match(/<table/g) ?? [])).toHaveLength(2);
  });
  it("labels unknown event end and the bounded query period without claiming ongoing illness", () => {
    const html = render({ ...data, endUnknown: true, eventInterval: { from: data.eventInterval.from, to: null } });
    expect(html).toContain("Sluttdato er ikke oppgitt"); expect(html).toContain("Viser målinger"); expect(html).not.toContain("Pågående");
  });
  it("makes empty measurement coverage explicit without manufactured chart values", () => {
    const html = render({ ...data, series: data.series.map(series => ({ ...series, observedDays: 0, points: series.points.map(point => ({ ...point, value: null })) })) });
    expect(html).toContain("Ingen Garmin-målinger i dette tidsrommet"); expect(html).not.toContain("recharts-line");
  });
});
