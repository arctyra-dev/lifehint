import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { EntryForm } from "../src/components/entry-form";
import type { DailyEntry, DayView } from "../src/contracts";
vi.mock("../src/components/text-capture", () => ({ TextCapture: () => null }));
const day: DayView = { date: "2026-10-20", kind: "night", entry: null, metrics: [], activities: [], sleep: null, weather: null, events: [] };
describe("synthetic sleeping arrangement control", () => {
  it("keeps an unanswered night badge immediately before the place badge even without a title", () => {
    const night = renderToStaticMarkup(createElement(EntryForm, { day, places: [], onRefresh() {} }));
    expect(night).toContain('aria-label="Soveforhold ikke oppgitt · endre soveforhold for natten"');
    expect(night.indexOf("endre soveforhold for natten")).toBeLessThan(night.indexOf("endre sted for natten"));
    expect(night).not.toContain("<select");
    const daytime = renderToStaticMarkup(createElement(EntryForm, { day: { ...day, kind: "day" }, places: [], onRefresh() {} }));
    expect(daytime).not.toContain("endre soveforhold");
    expect(daytime).toContain("endre sted for dagen");
  });
  it.each([
    ["alone", "Alene", "Alene"],
    ["shared_room", "Delt rom", "Sammen – delt rom, egen seng"],
    ["shared_bed", "Delt seng", "Sammen – delt seng"],
  ] as const)("shows the saved %s context with a short badge and complete accessible label", (value, short, full) => {
    const entry: DailyEntry = { id: "44444444-4444-4444-8444-444444444444", date: day.date, revision: 1, createdAt: "2026-10-20T10:00:00Z", updatedAt: "2026-10-20T10:00:00Z", source: { provider: "manual" }, sleepingArrangement: value, kind: "night", note: "", factors: [], symptoms: [], rememberedLater: true };
    const markup = renderToStaticMarkup(createElement(EntryForm, { day: { ...day, entry }, title: "Natt til tirsdag", places: [], onRefresh() {} }));
    expect(markup).toContain(`title="${full}"`);
    expect(markup).toContain(`aria-label="${full} · endre soveforhold for natten"`);
    expect(markup).toContain(`>${short}</span>`);
  });
});
