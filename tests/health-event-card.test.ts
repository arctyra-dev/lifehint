import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HealthEventCard } from "../src/components/health-event-card";

describe("event cards", () => {
  it("separates dates, symptoms, factors and reported actions without source labels", () => {
    const html = renderToStaticMarkup(createElement(HealthEventCard, { event: {
      id: "synthetic-event", type: "other", title: "Syntetisk hendelse", startDate: "2026-01-10", endDate: null,
      notes: "Syntetisk beskrivelse", symptoms: [{ code: "synthetic", label: "Syntetisk symptom", severity: null, notes: "Opprinnelig styrke: 8, skala uavklart" }],
      factors: [{ code: "synthetic_factor", label: "Syntetisk faktor", value: "Syntetisk detalj" }],
      actions: [{ id: "synthetic-action", title: "Syntetisk tiltak", details: "Brukerens opplysning" }], source: { provider: "prototype" }, importConflict: true,
    } }));
    expect(html).toContain("2026"); expect(html).toContain("Sluttdato ikke oppgitt");
    expect(html).toContain("Syntetisk symptom"); expect(html).not.toContain("skala uavklart");
    expect(html).toContain("Syntetisk faktor");
    expect(html).not.toContain("Målinger i perioden");
    expect(html).not.toContain("Nye kildeopplysninger");
    expect(html).toContain("Dette gjorde jeg"); expect(html).toContain("Brukerens opplysning");
    expect(html).not.toContain("Importert"); expect(html).not.toContain("Kilde og historikk");
  });
  it("presents old sectioned notes as readable sections while preserving their literal content", () => {
    const html=renderToStaticMarkup(createElement(HealthEventCard,{event:{id:"synthetic",type:"other",title:"Syntetisk",startDate:"2026-01-01",endDate:"2026-01-02",notes:"## interventions\nSyntetisk oppgitt tiltak\n## sleep\nSyntetisk hvile",source:{provider:"demo"}}}));
    expect(html).toContain("Oppgitte tiltak"); expect(html).toContain("Syntetisk oppgitt tiltak"); expect(html).not.toContain("## interventions");
  });
});
