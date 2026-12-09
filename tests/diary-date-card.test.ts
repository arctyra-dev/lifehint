import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { DayView } from "../src/contracts";
import { DiaryDateCard } from "../src/components/diary-date-card";

describe("linked diary date cards", () => {
  it("puts both period summaries inside one native link and preserves its navigation context", () => {
    const day: DayView = { date: "2026-10-20", kind: "day", entry: null, metrics: [], sleep: null, activities: [], events: [], weather: null };
    const html = renderToStaticMarkup(createElement(DiaryDateCard, { date: day.date, day, night: { ...day, kind: "night" }, href: "/history/2026-10-20?from=2026-10-01&source=demo&kind=night" }));
    expect(html.match(/<a\s/g)).toHaveLength(1);
    expect(html).toMatch(/<a[^>]*href="\/history\/2026-10-20\?from=2026-10-01&amp;source=demo&amp;kind=night"[^>]*>[\s\S]*<h2/);
    expect(html).toMatch(/<a\s[\s\S]*Natten til[\s\S]*Dagen[\s\S]*<\/a>/);
    expect(html).not.toContain("<button");
    expect(html).toContain("Åpne dagen");
  });
});
