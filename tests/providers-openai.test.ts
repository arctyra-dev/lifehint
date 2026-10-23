import { describe, expect, it } from "vitest";
import { explainInsights, extractCapture, transcribeAudio, validateCapture } from "../src/integrations/openai";
const context = { selectedDate: "2026-10-23", kind: "day" as const, recordedAt: "2026-10-23T10:00:00Z", timeZone: "Europe/Oslo", allowedFactors: [{ code: "alcohol", label: "Alkohol" }] };
const item = { type: "factor" as const, date: "2026-10-23", kind: "day" as const, label: "Alkohol", code: "alcohol", value: false, severity: null, unit: null, evidence: "Ikke alkohol", negated: true, uncertain: false, dateExplicit: false, kindExplicit: false, clarification: null };
describe("OpenAI boundary", () => {
  it("retains explicit negation but drafts uncertain facts, medical items and invented numbers", () => {
    const result = validateCapture({ items: [item, { ...item, type: "energy", value: 2, evidence: "sliten" }, { ...item, type: "medical", value: "5 mg", evidence: "5 mg" }, { ...item, uncertain: true }] }, "Ikke alkohol. sliten. 5 mg", context);
    expect(result.items.map((value) => value.canAutoSave)).toEqual([true, false, false, false]);
    expect(result.items[0].value).toBe(false);
  });
  it("drafts an unsupported date/night assignment and non-evidence hallucinations", () => {
    const result = validateCapture({ items: [{ ...item, date: "2026-10-22", kind: "night", evidence: "I går natt", dateExplicit: false, kindExplicit: false }, { ...item, evidence: "fantasi" }] }, "I går natt", context);
    expect(result.items.every((value) => !value.canAutoSave)).toBe(true);
  });
  it("does not let shortened evidence erase negation or assign a different factor", () => {
    const result = validateCapture({ items: [{ ...item, value: true, evidence: "alkohol", negated: false }, { ...item, value: false, evidence: "Ikke kaffe" }] }, "Ikke alkohol. Ikke kaffe.", context);
    expect(result.items.map((value) => value.canAutoSave)).toEqual([false, false]);
  });
  it("drafts negated numeric energy and quantities from their enclosing sentence", () => {
    const energy = validateCapture({ items: [{ ...item, type: "energy", value: 5, evidence: "energi 5", negated: true }] }, "Jeg hadde ikke energi 5.", context);
    const quantity = validateCapture({ items: [{ ...item, value: 2, evidence: "Alkohol 2", negated: true }] }, "Ikke Alkohol 2 glass.", context);
    const shortened = validateCapture({ items: [{ ...item, type: "energy", value: 5, evidence: "energi 5", negated: false }] }, "Jeg hadde ikke energi 5.", context);
    expect([energy, quantity, shortened].map((result) => result.items[0].canAutoSave)).toEqual([false, false, false]);
  });
  it("requires review for diagnosis context outside shortened evidence, including another line", () => {
    const note = { ...item, type: "note" as const, value: "influensa", evidence: "influensa", negated: false };
    const diagnosis = validateCapture({ items: [note] }, "Legen diagnostiserte meg med influensa.", context);
    const secondLine = validateCapture({ items: [note] }, "Rolig dag\nLegen diagnostiserte meg med influensa.", context);
    expect([diagnosis, secondLine].map((result) => result.items[0].canAutoSave)).toEqual([false, false]);
    const repeated = validateCapture({ items: [note] }, "Jeg leste ordet influensa. Legen diagnostiserte meg med influensa.", context);
    expect(repeated.items[0].canAutoSave).toBe(false);
  });
  it("preserves explicit boolean absence and verbatim ordinary negative notes", () => {
    const result = validateCapture({ items: [item, { ...item, type: "note", label: "Notat", value: "Jeg spiste ikke frokost", evidence: "Jeg spiste ikke frokost", negated: true }] }, "Ikke alkohol. Jeg spiste ikke frokost.", context);
    expect(result.items.map((value) => value.canAutoSave)).toEqual([true, true]);
    expect(result.items.map((value) => value.value)).toEqual([false, "Jeg spiste ikke frokost"]);
  });
  it("does not reinterpret hours as severity or energy and does not invent a quantity unit", () => {
    const result = validateCapture({ items: [{ ...item, type: "symptom", label: "Hodepine", value: "Hodepine", evidence: "Hodepine i 3 timer", severity: 3, negated: false }, { ...item, type: "energy", value: 3, evidence: "energi etter 3 timer", negated: false }, { ...item, value: 2, unit: "glass", evidence: "alkohol etter 2 dager", negated: false }] }, "Hodepine i 3 timer. energi etter 3 timer. alkohol etter 2 dager.", context);
    expect(result.items.map((value) => value.canAutoSave)).toEqual([false, false, false]);
    const scale = validateCapture({ items: [{ ...item, type: "energy", value: 5, evidence: "energi 3/5", negated: false }, { ...item, type: "symptom", label: "Hodepine", value: "Hodepine", severity: 5, evidence: "Hodepine 3/5", negated: false }] }, "energi 3/5. Hodepine 3/5.", context);
    expect(scale.items.map((value) => value.canAutoSave)).toEqual([false, false]);
  });
  it("sends strict Responses schema with store false and never adds transcript tools", async () => {
    const result = await extractCapture("Ikke alkohol", context, { apiKey: "synthetic", fetch: async (_input, init) => {
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({ model: "gpt-5.6-terra", store: false, text: { format: { type: "json_schema", strict: true } } });
      expect(body.tools).toBeUndefined();
      return Response.json({ id: "synthetic-response", status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ items: [item] }) }] }], usage: { input_tokens: 100, output_tokens: 40 } });
    } });
    expect(result.items[0].canAutoSave).toBe(true);
    expect(result.usage).toMatchObject({ inputTokens: 100, outputTokens: 40, costUsd: null });
  });
  it("enforces completed recording duration before sending audio", async () => {
    await expect(transcribeAudio({ audio: new Blob(["synthetic"]), durationSeconds: 91, completed: true }, { apiKey: "synthetic", fetch: async () => { throw Error("must not fetch"); } })).rejects.toThrow();
    const response = await transcribeAudio({ audio: new Blob(["synthetic"], { type: "audio/webm" }), durationSeconds: 5, completed: true }, { apiKey: "synthetic", fetch: async (_input, init) => {
      expect((init?.body as FormData).get("model")).toBe("gpt-transcribe");
      return Response.json({ text: "Syntetisk notat", usage: { type: "duration", seconds: 5 } });
    } });
    expect(response.text).toBe("Syntetisk notat");
  });
  it("returns template fallback for refused explanations without hidden retries", async () => {
    const result = await explainInsights([], { apiKey: "synthetic", fetch: async () => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] }) });
    expect(result.aiGenerated).toBe(false);
  });
  it("shows grounded prose and rejects unknown citations, invented values and clinical conclusions", async () => {
    const computed = [{ id: "synthetic-insight", date: "2026-10-23", title: "HRV", text: "Verifisert mal", category: "observation" as const, metrics: [{ code: "hrv_overnight", label: "HRV", value: 45, unit: "ms", date: "2026-10-23", source: { provider: "demo" as const }, baseline: 40, delta: 5, coverage: 0.5 }], sourceRefs: [], coverage: 0.5, generatedAt: "2026-10-23T10:00:00Z", version: 1, superseded: false, aiGenerated: false }];
    const run = (text: string, sourceIds = ["synthetic-insight"]) => explainInsights(computed, { apiKey: "synthetic", fetch: async () => Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify({ text, sourceIds }) }] }] }) });
    expect(await run("HRV er 45 ms, sammenlignet med medianen 40 ms.")).toMatchObject({ text: "HRV er 45 ms, sammenlignet med medianen 40 ms.", aiGenerated: true, sourceIds: ["synthetic-insight"] });
    for (const promise of [run("HRV er 99 ms."), run("HRV er 45 ms.", ["unknown"]), run("Du har kreft."), run("Ta mer medisin."), run("Det er 45 prosent risiko.")]) expect(await promise).toMatchObject({ text: "Verifisert mal", aiGenerated: false });
  });
});
