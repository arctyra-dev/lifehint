import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DailyObservation } from "../src/components/daily-detail";

describe("shared daily observation", () => {
  it("presents the saved observation with its existing evidence control and connection recovery", () => {
    const html = renderToStaticMarkup(createElement(DailyObservation, { context: { metrics: [], insight: { id: "synthetic", date: "2026-10-20", title: "Syntetisk observasjon", text: "Dette var kjent for datoen.", category: "observation", metrics: [], sourceRefs: [], coverage: 1, generatedAt: "2026-10-20T12:00:00Z", version: 1, superseded: false, aiGenerated: false }, connections: [{ id: "synthetic-garmin", provider: "garmin", status: "expired", lastSyncedAt: null, expiresAt: null, error: null }] } }));
    expect(html).toContain("Syntetisk observasjon"); expect(html).toContain("Dette var kjent for datoen."); expect(html).toContain("Se grunnlaget");
    expect(html).toMatch(/<article[^>]+aria-label="Syntetisk observasjon">/);
    expect(html).toMatch(/<h3[^>]*>Syntetisk observasjon<\/h3>/);
    expect(html).not.toContain("data-section-disclosure");
    expect(html).toContain('href="/settings#tilkoblinger"'); expect(html).toContain("Garmin-innstillinger"); expect(html).toContain("Garmin-tilkoblingen trenger oppfølging.");
    expect(html).not.toContain("Forklart med KI");
  });
  it("does not invent an observation when no snapshot exists", () => {
    const html = renderToStaticMarkup(createElement(DailyObservation, { context: { metrics: [], insight: null, connections: [] } }));
    expect(html).not.toContain("Dagsstatus"); expect(html).not.toContain("Se grunnlaget");
  });
});
