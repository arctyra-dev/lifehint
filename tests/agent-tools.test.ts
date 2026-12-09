import { describe, expect, it } from "vitest";
import { z } from "zod";
import { agentCallSchema, agentTools } from "../src/contracts/agent-tools";

const date = "2026-01-15";
const change = { date, kind: "night", expectedRevision: 0, requestId: crypto.randomUUID() };

describe("browser agent tool contracts", () => {
  it("publishes closed object schemas and rejects tools outside the catalogue", () => {
    for (const { schema } of Object.values(agentTools)) {
      expect(z.toJSONSchema(schema)).toMatchObject({ type: "object", additionalProperties: false });
    }
    expect(agentCallSchema.safeParse({ name: "account_export", grantId: crypto.randomUUID(), input: {} }).success).toBe(false);
  });

  it("requires explicit changes and prevents changes to undisclosed fields", () => {
    const schema = agentTools.save_journal_entry.schema;
    expect(schema.parse({ ...change, rating: 3 })).not.toHaveProperty("note");
    for (const patch of [{}, { note: " " }, { rating: 0 }, { rating: 2, placeId: crypto.randomUUID() }]) {
      expect(schema.safeParse({ ...change, ...patch }).success).toBe(false);
    }
    expect(schema.safeParse({ ...change, note: "Syntetisk notat" }).success).toBe(true);
  });

  it("accepts structured journal changes without inventing omitted fields", () => {
    const schema = agentTools.save_journal_entry.schema;
    const factors = [{ code: "custom_synthetic", label: "Syntetisk faktor", value: null, time: null }];
    const symptoms = [{ code: "custom_synthetic", label: "Syntetisk symptom", severity: null }];
    expect(schema.parse({ ...change, factors })).toEqual({ ...change, factors });
    expect(schema.parse({ ...change, symptoms })).toEqual({ ...change, symptoms });
    expect(schema.parse({ ...change, factors: [], symptoms: [] })).toMatchObject({ factors: [], symptoms: [] });
    for (const sleepingArrangement of ["alone", "shared_room", "shared_bed", null]) {
      expect(schema.safeParse({ ...change, sleepingArrangement }).success).toBe(true);
      expect(schema.safeParse({ ...change, kind: "day", sleepingArrangement }).success).toBe(false);
    }
    expect(schema.parse({ ...change, rating: 2 })).not.toHaveProperty("sleepingArrangement");
  });

  it("rejects unknown structured fields instead of silently discarding input", () => {
    const schema = agentTools.save_journal_entry.schema;
    for (const patch of [
      { factors: [{ code: "synthetic", label: "Syntetisk", value: true, source: "garmin" }] },
      { symptoms: [{ code: "synthetic", label: "Syntetisk", diagnosis: true }] },
      { symptoms: [{ code: "synthetic", label: "Syntetisk", severity: 0 }] },
      { sleepingArrangement: "unknown" },
    ]) expect(schema.safeParse({ ...change, ...patch }).success).toBe(false);
  });
});
