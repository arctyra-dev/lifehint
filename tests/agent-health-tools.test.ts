import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { healthAgentTools } from "../src/contracts/agent-health-tools";

vi.mock("server-only", () => ({}));

import { assertTestDatabase } from "../scripts/local";
import { applyHealthAgentProposal, prepareHealthAgentProposal, readHealthAgentTool, writeHealthAgentTool } from "../src/server/agent-health-tools";
import { getDb } from "../src/server/db";
import { createHealthEventWithInsights } from "../src/server/event-jobs";
import { getHealthRecord, saveHealthRecord } from "../src/server/health-records";
import { createLabGroup, renameLabGroup } from "../src/server/lab-groups";

const request = () => ({ requestId: crypto.randomUUID() });

describe("health agent tool contracts", () => {
  it("validates group revisions, complete unique order and closed metric inputs", () => {
    const groupId = crypto.randomUUID();
    expect(healthAgentTools.create_lab_group.schema.parse({ ...request(), name: "  Syntetisk gruppe  " }).name).toBe("Syntetisk gruppe");
    expect(healthAgentTools.rename_lab_group.schema.safeParse({ ...request(), groupId, name: "Ny" }).success).toBe(false);
    expect(healthAgentTools.reorder_lab_groups.schema.safeParse({ ...request(), groupIds: [groupId, groupId], expectedOrder: [groupId] }).success).toBe(false);
    expect(healthAgentTools.get_health_event_metrics.schema.safeParse({ eventId: groupId, timeZone: "UTC" }).success).toBe(false);
    expect(healthAgentTools.get_health_event_metrics.schema.parse({ eventId: groupId, from: "2026-01-01", to: "2026-01-03" })).toHaveProperty("from", "2026-01-01");
  });
  it("exports closed browser schemas and preserves omitted patches", () => {
    for (const tool of Object.values(healthAgentTools)) {
      expect(z.toJSONSchema(tool.schema)).toMatchObject({ type: "object", additionalProperties: false });
    }
    const recordId = crypto.randomUUID();
    const patch = { ...request(), recordId, expectedRevision: 1 };
    expect(healthAgentTools.save_health_goal.schema.parse({ ...patch, goalCategory: "training" })).not.toHaveProperty("notes");
    expect(healthAgentTools.propose_health_record_change.schema.parse({ ...patch, record: { kind: "lab", value: 5 } }).record)
      .not.toHaveProperty("notes");
    expect(healthAgentTools.propose_health_record_change.schema.safeParse({
      ...patch, record: { kind: "lab", name: "Syntetisk", reviewedImportConflict: true },
    }).success).toBe(false);
    expect(healthAgentTools.save_health_event.schema.safeParse({ ...request(), title: "Syntetisk", notes: "Ekstra" }).success).toBe(false);
  });
});

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) assertTestDatabase(testUrl);
const owner = crypto.randomUUID(), other = crypto.randomUUID();

describe.skipIf(!testUrl)("health agent operations on synthetic data", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    const db = getDb();
    for (const userId of [owner, other]) {
      await db`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId + '@synthetic.test'})`;
      await db`insert into public.profiles(user_id,is_demo) values(${userId},true)`;
    }
  });
  afterAll(async () => {
    const db = getDb();
    await db`delete from auth.users where id in (${owner},${other})`;
    await db.end();
  });

  it("writes groups in the caller transaction with ownership and revision checks", async () => {
    const create = { ...request(), name: "Syntetisk agentgruppe" };
    const created = await getDb().begin(tx => writeHealthAgentTool(tx, owner, "create_lab_group", create));
    const group = created.data as { id: string; revision: number };
    const rename = { ...request(), groupId: group.id, expectedRevision: group.revision, name: "Ny syntetisk gruppe" };
    await getDb().begin(tx => writeHealthAgentTool(tx, owner, "rename_lab_group", rename));
    await expect(getDb().begin(tx => writeHealthAgentTool(tx, owner, "rename_lab_group", { ...rename, ...request() }))).rejects.toMatchObject({ status: 409 });
    await expect(getDb().begin(tx => writeHealthAgentTool(tx, other, "rename_lab_group", { ...rename, ...request() }))).rejects.toMatchObject({ status: 404 });
    const rows = await getDb()`select id from public.lab_result_groups where user_id=${owner} order by position,created_at,id`;
    const expectedOrder = rows.map(row => String(row.id));
    const groupIds = [...expectedOrder].reverse();
    const order = { ...request(), expectedOrder, groupIds };
    expect(await getDb().begin(tx => writeHealthAgentTool(tx, owner, "reorder_lab_groups", order)))
      .toMatchObject({ data: { groups: groupIds.map(id => ({ id })) } });
    expect(await getDb().begin(tx => writeHealthAgentTool(tx, owner, "reorder_lab_groups", order)))
      .toMatchObject({ data: { groups: groupIds.map(id => ({ id })) } });
    await expect(getDb().begin(tx => writeHealthAgentTool(tx, owner, "reorder_lab_groups", {
      ...request(), expectedOrder: [], groupIds,
    }))).rejects.toMatchObject({ status: 409 });
    const rollback = { ...request(), name: "Syntetisk tilbakeført gruppe" };
    await expect(getDb().begin(async tx => {
      await writeHealthAgentTool(tx, owner, "create_lab_group", rollback);
      throw new Error("synthetic rollback");
    })).rejects.toThrow("synthetic rollback");
    expect(await getDb()`select request_id from private.request_receipts where user_id=${owner} and request_id=${rollback.requestId}`).toHaveLength(0);
    expect(await getDb()`select id from public.lab_result_groups where user_id=${owner} and name=${rollback.name}`).toHaveLength(0);
  });

  it("reads scoped summaries and preserves existing notes during a goal update", async () => {
    const goal = await saveHealthRecord(owner, { kind: "goal", name: "Syntetisk mål", notes: "Opprinnelig merknad" });
    const stranger = await saveHealthRecord(other, { kind: "goal", name: "En annen testkonto", notes: "" });
    const list = await readHealthAgentTool(owner, "list_health_records", { kind: "goal", limit: 1 });
    expect(list).toMatchObject({ items: [{ id: goal.id, name: goal.name }], nextOffset: null });
    expect(JSON.stringify(list)).not.toContain("Opprinnelig merknad");
    await expect(readHealthAgentTool(owner, "get_health_record", { recordId: stranger.id })).rejects.toMatchObject({ status: 404 });
    await getDb().begin(tx => writeHealthAgentTool(tx, owner, "save_health_goal", {
      ...request(), recordId: goal.id, expectedRevision: goal.revision, goalCategory: "training",
    }));
    expect(await readHealthAgentTool(owner, "get_health_record", { recordId: goal.id })).toMatchObject({
      notes: "Opprinnelig merknad", details: { goalCategory: "training" }, revision: 2,
    });
  });

  it("retains event details when permitted title or date fields change", async () => {
    const event = await createHealthEventWithInsights(owner, {
      type: "other", title: "Syntetisk hendelse", startDate: "2026-02-03", endDate: "2026-02-05",
      notes: "Behold syntetisk tekst", symptoms: [{ code: "synthetic", label: "Syntetisk symptom" }],
    });
    await getDb().begin(tx => writeHealthAgentTool(tx, owner, "save_health_event", {
      ...request(), eventId: event.id, expectedRevision: event.revision, title: "Nytt syntetisk navn",
    }));
    expect(await readHealthAgentTool(owner, "get_health_event", { eventId: event.id })).toMatchObject({
      title: "Nytt syntetisk navn", endDate: "2026-02-05", notes: "Behold syntetisk tekst", symptoms: [{ code: "synthetic" }],
    });
  });

  it("prepares exact clinical field changes before saving, then preserves source and other facts", async () => {
    const lab = await saveHealthRecord(owner, { kind: "lab", name: "Syntetisk prøve", value: 5, unit: "ms", notes: "Eksisterende notat" });
    const input = { ...request(), recordId: lab.id, expectedRevision: lab.revision, record: { kind: "lab", value: 8 } };
    const candidate = await getDb().begin(tx => prepareHealthAgentProposal(tx, owner, input));
    expect(candidate.preview.fields).toContainEqual({ label: "Verdi", before: "5", after: "8" });
    expect(await getHealthRecord(owner, lab.id)).toMatchObject({ record: { value: 5 } });
    await expect(getDb().begin(tx => prepareHealthAgentProposal(tx, other, input))).rejects.toMatchObject({ status: 404 });
    await getDb().begin(tx => applyHealthAgentProposal(tx, owner, candidate.payload, crypto.randomUUID()));
    expect(await getHealthRecord(owner, lab.id)).toMatchObject({
      record: { value: 8, unit: "ms", notes: "Eksisterende notat", source: { provider: lab.source.provider, externalId: lab.source.externalId } },
    });
    await expect(getDb().begin(tx => applyHealthAgentProposal(tx, owner, candidate.payload, crypto.randomUUID())))
      .rejects.toMatchObject({ status: 409 });
  });

  it("detects group changes after proposal and supports a confirmed new clinical record", async () => {
    const group = await createLabGroup(owner, { ...request(), name: "Syntetisk prøvegruppe" });
    const candidate = await getDb().begin(tx => prepareHealthAgentProposal(tx, owner, {
      ...request(), record: { kind: "lab", name: "Ny syntetisk prøve", value: 3, labGroupId: group.id },
    }));
    expect(candidate.preview.fields).toContainEqual({ label: "Prøvegruppe", before: "Ikke angitt", after: group.name });
    await renameLabGroup(owner, group.id, { ...request(), name: "Endret gruppe", expectedRevision: group.revision });
    await expect(getDb().begin(tx => applyHealthAgentProposal(tx, owner, candidate.payload, crypto.randomUUID())))
      .rejects.toMatchObject({ status: 409 });
    const fresh = await getDb().begin(tx => prepareHealthAgentProposal(tx, owner, {
      ...request(), record: { kind: "lab", name: "Ny syntetisk prøve", value: 3, labGroupId: group.id },
    }));
    const saved = await getDb().begin(tx => applyHealthAgentProposal(tx, owner, fresh.payload, crypto.randomUUID()));
    expect(await readHealthAgentTool(owner, "get_health_record", { recordId: saved.id })).toMatchObject({ value: 3, labGroupId: group.id });
  });

  it("proposes sensitive event details while preserving their original data until approval", async () => {
    const event = await createHealthEventWithInsights(owner, {
      type: "injury", title: "Syntetisk skade", startDate: "2026-02-03", notes: "Syntetisk gammelt notat",
      symptoms: [{ code: "synthetic_event", label: "Syntetisk symptom" }],
    });
    const candidate = await getDb().begin(tx => prepareHealthAgentProposal(tx, owner, {
      ...request(), eventId: event.id, expectedRevision: event.revision, notes: "Syntetisk nytt notat",
    }, "propose_health_event_change"));
    expect(candidate.preview.fields).toContainEqual({ label: "Notat", before: event.notes, after: "Syntetisk nytt notat" });
    expect(await readHealthAgentTool(owner, "get_health_event", { eventId: event.id })).toMatchObject({ notes: event.notes });
    await getDb().begin(tx => applyHealthAgentProposal(tx, owner, candidate.payload, crypto.randomUUID()));
    expect(await readHealthAgentTool(owner, "get_health_event", { eventId: event.id })).toMatchObject({
      notes: "Syntetisk nytt notat", symptoms: [{ code: "synthetic_event" }], type: "injury",
    });
  });

  it("shows a documented legacy field in review without exposing the raw import object", async () => {
    const db = getDb();
    const externalId = crypto.randomUUID();
    const [legacy] = await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id)
      values(${owner},'condition',${db.json({
        name: "Syntetisk tilstand", notes: "", details: { original: { frequency: "Sjeldent", hidden: "Syntetisk råfelt" } },
        source: { provider: "prototype", externalId },
      })},'prototype',${externalId}) returning id,revision`;
    const detail = await readHealthAgentTool(owner, "get_health_record", { recordId: legacy.id });
    expect(detail).toMatchObject({ unconfirmedFacts: [{ key: "frequency", value: "Sjeldent", unconfirmed: true }] });
    expect(JSON.stringify(detail)).not.toContain("Syntetisk råfelt");
    const proposal = await db.begin(tx => prepareHealthAgentProposal(tx, owner, {
      ...request(), recordId: legacy.id, expectedRevision: legacy.revision, record: { kind: "condition", frequency: "Av og til" },
    }));
    expect(proposal.preview.fields).toContainEqual({ label: "Hyppighet", before: "Sjeldent (fra eldre kilde)", after: "Av og til" });
  });
});
