import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ClinicalChoiceSlider } from "../src/components/clinical-choice-slider";
import { severityOptions, conditionFrequencyOptions } from "../src/domain/clinical-choice-options";

describe("clinical choice slider presentation", () => {
  it("keeps an unknown historical value neutral without emitting a selection", () => {
    const changes: string[] = [];
    const html = renderToStaticMarkup(createElement(ClinicalChoiceSlider, { label: "Alvorlighetsgrad", value: "", options: severityOptions, legacyValue: "synthetic legacy detail", severity: true, onChange: value => changes.push(value) }));
    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-valuetext="Ikke oppgitt"');
    expect(html).toContain('data-selected="false"');
    expect(html).toContain("synthetic legacy detail");
    expect(html).toContain("Mild"); expect(html).toContain("Alvorlig");
    expect(changes).toEqual([]);
  });
  it("names a confirmed step and renders frequency independently", () => {
    const html = renderToStaticMarkup(createElement(ClinicalChoiceSlider, { label: "Hyppighet", value: "Ofte", options: conditionFrequencyOptions, onChange: () => {} }));
    expect(html).toContain('data-level="2"');
    expect(html).toContain('aria-valuetext="Ofte"');
    expect(html).toContain('aria-valuemax="5"');
    expect(html).toContain("Hele tiden");
    expect(html).not.toContain('role="radio"');
  });
});
