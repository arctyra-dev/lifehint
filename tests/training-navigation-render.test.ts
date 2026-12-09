import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/training" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

import { TrainingNavigation } from "../src/components/training-subnavigation";

describe("training navigation", () => {
  it.each([
    ["/training", "/training", "Økter"],
    ["/training/exercises", "/training/exercises", "Øvelser"],
    ["/training/exercises/synthetic-exercise", "/training/exercises", "Øvelser"],
  ])("marks only the current destination at %s", (pathname, selectedHref, selectedLabel) => {
    route.pathname = pathname;
    const html = renderToStaticMarkup(createElement(TrainingNavigation));
    expect(html).toContain('aria-label="Trening"');
    const links = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
    expect(links).toHaveLength(2);
    const current = links.filter(link => link.includes('aria-current="page"'));
    expect(current).toHaveLength(1);
    expect(current[0]).toContain(`href="${selectedHref}"`);
    expect(current[0]).toContain(`>${selectedLabel}</a>`);
    expect(links.join("")).toContain('href="/training"');
    expect(links.join("")).toContain('href="/training/exercises"');
  });
});
