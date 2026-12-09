import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DailyDateNavigation } from "../src/components/daily-date-navigation";

describe("shared daily date bar", () => {
  it("keeps diary query context on previous links and never creates a future link", () => {
    const html = renderToStaticMarkup(createElement(DailyDateNavigation, { date: "2026-10-20", maxDate: "2026-10-20", previous: "/history/2026-10-19?source=demo&kind=night", onSelectDate: () => {} }));
    expect(html).toContain('href="/history/2026-10-19?source=demo&amp;kind=night"');
    expect(html).toContain('aria-label="Neste dag"'); expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain("/history/2026-10-21");
    expect(html).toContain('href="#night"'); expect(html).toContain('href="#day"');
    expect(html).toContain('max="2026-10-20"');
  });
});
