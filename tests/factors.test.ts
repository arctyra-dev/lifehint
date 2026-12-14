import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FactorPicker } from "../src/components/factor-picker";
import { entryInputSchema, type EntryKind, type FactorLog } from "../src/contracts";
import { withFactorDetails, addFactorToDraft, factorSuggestions, factorPickerChoices, canCreateCustomFactor, captureFactorSuggestions } from "../src/domain/factors";
import { validateCapture, type CaptureContext } from "../src/integrations/openai";
import { captureItems } from "../src/worker/policy";
import { buildContextInsights, type ContextObservation } from "../src/domain/context-analysis";
import type { Metric } from "../src/contracts";

describe("period-specific factor suggestions", () => {
  it("finds a personal suggestion before defaults and prevents duplicate creation", () => {
    const personal = [{ code: "custom_synthetic", label: "Syntetisk tur", group: "Egne", periods: ["night" as const] }];
    expect(factorPickerChoices("night", [], "", personal)[0]).toEqual(personal[0]);
    expect(factorPickerChoices("night", [], "  SYNTETISK ", personal)).toEqual(personal);
    expect(canCreateCustomFactor(" syntetisk TUR ", [], personal)).toBe(false);
    const selected = [{ ...personal[0], value: true }];
    expect(factorPickerChoices("night", selected, "syntetisk", personal)).toEqual([]);
  });

  it("uses an empty optional detail as affirmative and preserves other historical metadata", () => {
    const original:FactorLog={code:"synthetic",label:"Syntetisk faktor",value:0,unit:"syntetisk enhet",time:"12:00"};
    expect(withFactorDetails(original,"")).toEqual({...original,value:true});
    expect(withFactorDetails(original,"Syntetisk detalj")).toEqual({...original,value:"Syntetisk detalj"});
    expect(original.value).toBe(0);
  });
  it("adds affirmative factors without changing legacy values or duplicating codes and names", () => {
    const legacy: FactorLog[] = [{ code: "old", label: "Syntetisk gammel", value: null, unit: "x" }];
    const added = addFactorToDraft(legacy, "new", "Syntetisk ny");
    expect(added).toEqual([...legacy, { code: "new", label: "Syntetisk ny", value: true }]);
    expect(legacy).toHaveLength(1);
    expect(addFactorToDraft(added, "new", "Annet navn")).toEqual(added);
    expect(addFactorToDraft(added, "other", " SYNTETISK NY ")).toEqual(added);
  });
  it("offers alcohol on the day and bathroom visits on the night without changing existing codes", () => {
    const codes = (kind: EntryKind) => factorSuggestions(kind).map((factor) => factor.code);
    expect(codes("day")).toContain("alcohol");
    expect(codes("night")).not.toContain("alcohol");
    expect(codes("night")).toEqual(expect.arrayContaining(["restless_sleep", "light_bedroom", "night_toilet", "bedroom_noise", "bedroom_temperature"]));
    expect(codes("day")).not.toContain("restless_sleep");
  });

  it("lets an explicit night search find alcohol under its existing code instead of an invisible custom duplicate", () => {
    expect(factorPickerChoices("night", [], "").map((factor) => factor.code)).not.toContain("alcohol");
    expect(factorPickerChoices("night", [], "  ALKOHOL  ").map((factor) => factor.code)).toEqual(["alcohol"]);
    expect(canCreateCustomFactor("  ALKOHOL  ", [])).toBe(false);
    expect(factorPickerChoices("night", [{ code: "alcohol", label: "Alkohol", value: true }], "alkohol")).toEqual([]);
  });

  it("allows a genuinely custom factor in either period while preventing duplicate selected labels", () => {
    expect(canCreateCustomFactor("Syntetisk uvant rutine", [])).toBe(true);
    expect(canCreateCustomFactor("", [])).toBe(false);
    const selected: FactorLog[] = [{ code: "custom_synthetic", label: "Syntetisk uvant rutine", value: null }];
    expect(canCreateCustomFactor("  SYNTETISK UVANT RUTINE ", selected)).toBe(false);
    expect(factorPickerChoices("day", selected, "").map((factor) => factor.code)).toContain("exercise");
    expect(factorPickerChoices("night", selected, "").map((factor) => factor.code)).toContain("night_toilet");
    expect(selected[0].value).toBeNull();
  });

  it("keeps historical off-period values, custom factors, units and unknown answers in a new night save", () => {
    const factors: FactorLog[] = [
      { code: "alcohol", label: "Historisk alkoholfaktor", value: 1, unit: "syntetisk enhet", time: "20:00" },
      { code: "custom_synthetic_old", label: "Eldre syntetisk faktor", value: null },
      { code: "restless_sleep", label: "Huskede oppvåkninger", value: false },
    ];
    const saved = entryInputSchema.parse({ date: "2026-10-23", kind: "night", requestId: "cccaef34-0960-45dd-8b79-3e70161dfc1d", factors });
    expect(saved.factors).toEqual(factors);
    expect(saved.factors.some((factor) => factor.code === "night_toilet")).toBe(false);
    expect(factorPickerChoices("night", factors, "").map((factor) => factor.code)).not.toContain("restless_sleep");
    expect(saved.factors[1].value).toBeNull();
    const html = renderToStaticMarkup(createElement(FactorPicker, { kind: "night", factors: saved.factors, onChange: () => {} }));
    expect(html).toContain("Historisk alkoholfaktor");
    expect(html).toContain("Eldre syntetisk faktor");
    expect(html).toContain("· ukjent");
    expect(html).toContain("· nei");
  });

  it("uses night extraction suggestions ordinarily and permits a reviewed previous-evening day proposal without copying it to night", () => {
    expect(captureFactorSuggestions("night", "Toalettbesøk om natten").map((factor) => factor.code)).toContain("night_toilet");
    expect(captureFactorSuggestions("night", "Alkohol").map((factor) => factor.code)).not.toContain("alcohol");
    const text = "I går kveld: Alkohol";
    const context: CaptureContext = { selectedDate: "2026-10-24", kind: "night", recordedAt: "2026-10-24T09:00:00Z", timeZone: "Europe/Oslo", allowedFactors: captureFactorSuggestions("night", text) };
    const extraction = validateCapture({ items: [{ type: "factor", date: "2026-10-23", kind: "day", label: "Alkohol", code: "alcohol", value: true, severity: null, unit: null, evidence: text, negated: false, uncertain: false, dateExplicit: true, kindExplicit: true, clarification: null }] }, text, context);
    expect(context.allowedFactors.map((factor) => factor.code)).toContain("alcohol");
    const proposals = captureItems(extraction.items, "2026-10-24", "night", true);
    expect(proposals).toHaveLength(1);
    expect(proposals[0]).toMatchObject({ kind: "day", date: "2026-10-23", status: "draft", value: { code: "alcohol", value: true } });
    expect(proposals[0].clarification).toContain("Bekreft dato");
  });

  it("retains day D−1 to night D analysis chronology and immutable historical values", () => {
    const source = { provider: "demo" as const, externalId: "synthetic:factor-chronology", knownAt: "2026-10-24T08:00:00Z" };
    const contexts: ContextObservation[] = [{ date: "2026-10-22", kind: "day", type: "factor", code: "alcohol", label: "Alkohol", value: true, source }, { date: "2026-10-23", kind: "night", type: "factor", code: "alcohol", label: "Historisk alkoholfaktor", value: 2, source }];
    const metrics: Metric[] = [{ code: "sleep_duration", label: "Søvnlengde", date: "2026-10-23", value: 25000, unit: "s", source }];
    const before = JSON.stringify({ metrics, contexts });
    const insights = buildContextInsights(metrics, contexts, "2026-10-24", "2026-10-24T09:00:00Z");
    const sleep = insights.find((insight) => insight.metrics.some((metric) => metric.code === "factor:alcohol::sleep_duration:paired_days"));
    expect(sleep?.metrics.find((metric) => metric.code.endsWith(":paired_days"))?.value).toBe(1);
    expect(sleep?.title).toContain("natten til neste dag");
    factorSuggestions("night");
    expect(JSON.stringify({ metrics, contexts })).toBe(before);
    expect(buildContextInsights([{ ...metrics[0], date: "2026-10-22" }], contexts, "2026-10-24", "2026-10-24T09:00:00Z").find((insight) => insight.metrics.some((metric) => metric.code === "factor:alcohol::sleep_duration:paired_days"))?.metrics.find((metric) => metric.code.endsWith(":paired_days"))?.value).toBe(0);
  });
});
