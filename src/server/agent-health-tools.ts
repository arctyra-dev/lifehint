import "server-only";
import { z } from "zod";
import { healthAgentTools } from "@/contracts/agent-health-tools";
import type { ClinicalRecord } from "@/contracts";
import { healthEventInputSchema, healthEventPatchSchema } from "@/domain/health-events";
import { healthRecordFact, type HealthRecordFactKey } from "@/domain/health-record-facts";
import { healthRecordInputSchema, mergeHealthRecordData } from "@/domain/health-records";
import { reconciliationDataHash } from "@/lib/reconciliation-hash";
import { getDb, type Transaction } from "./db";
import { createHealthEventWithInsightsTx, updateHealthEventWithInsightsTx } from "./event-jobs";
import { clinicalRecordView, saveHealthRecordTx } from "./health-records";
import { createLabGroupTx, renameLabGroupTx, setLabGroupOrderTx, labRequestReceipt, saveLabReceipt } from "./lab-groups";
import { getEventMetrics } from "./event-metrics";
import { eventView } from "./repository";
import { assertCalendarDate, HttpError } from "./validation";

type HealthToolName = keyof typeof healthAgentTools;
type Row = Record<string, unknown>;
type Group = { id: string; name: string; revision: number };
type ReviewField = { label: string; before: string; after: string };

function recordSummary(record: ClinicalRecord) {
  return {
    id: record.id, kind: record.kind, subtype: record.subtype, name: record.name, date: record.date,
    labGroupId: record.labGroupId, revision: record.revision, needsReview: record.needsReview,
    source: { provider: record.source.provider, knownAt: record.source.knownAt, importedAt: record.source.importedAt },
  };
}

function editableDetails(details: ClinicalRecord["details"]) {
  return {
    severity: details?.severity, frequency: details?.frequency, intakeTime: details?.intakeTime,
    startedOn: details?.startedOn, stoppedOn: details?.stoppedOn, goalCategory: details?.goalCategory,
    preferenceStance: details?.preferenceStance, preferencePriority: details?.preferencePriority,
    dose: details?.dose,
  };
}

const legacyFactKeys: readonly HealthRecordFactKey[] = ["severity", "frequency", "intakeTime", "startedOn", "stoppedOn"];
const fieldValue = (value: unknown) =>
  value === null || typeof value === "string" || (typeof value === "number" && Number.isFinite(value)) ? value : undefined;

function eventSummary(row: Row) {
  const event = eventView(row);
  return {
    id: event.id, type: event.type, title: event.title, startDate: event.startDate, endDate: event.endDate,
    revision: event.revision, importConflict: event.importConflict, source: event.source.provider,
  };
}

function paged<T>(rows: T[], limit: number, offset: number) {
  return { items: rows.slice(0, limit), nextOffset: rows.length > limit ? offset + limit : null };
}

const recordNotFound = () => new HttpError(404, "NOT_FOUND", "Opplysningen finnes ikke.");
const healthRevisionConflict = () => new HttpError(409, "REVISION_CONFLICT", "Opplysningen er endret. Hent nyeste versjon.");
const importReview = () => new HttpError(409, "IMPORT_REVIEW_REQUIRED", "Gjennomgå den importerte opplysningen i Helse først.");

export async function readHealthAgentTool(userId: string, name: HealthToolName, input: unknown, timeZone = "Europe/Oslo") {
  const db = getDb();
  switch (name) {
    case "get_health_event_metrics": {
      const { eventId, from, to } = healthAgentTools.get_health_event_metrics.schema.parse(input);
      return getEventMetrics(userId, eventId, timeZone, { from, to });
    }
    case "list_health_records": {
      const { kind, limit = 20, offset = 0 } = healthAgentTools.list_health_records.schema.parse(input);
      const rows = await db`select id,kind,subtype,revision,needs_review,source_provider,external_id,known_at,lab_group_id,
        jsonb_build_object('name', data->'name', 'date', data->'date') as data
        from public.clinical_records where user_id=${userId} and kind=${kind}
        order by known_at desc,id desc limit ${limit + 1} offset ${offset}`;
      return paged(rows.map(row => recordSummary(clinicalRecordView(row))), limit, offset);
    }
    case "get_health_record": {
      const { recordId } = healthAgentTools.get_health_record.schema.parse(input);
      const [row] = await db`select * from public.clinical_records where user_id=${userId} and id=${recordId}
        and kind in ('condition','regimen','lab','goal','preference')`;
      if (!row) throw recordNotFound();
      const record = clinicalRecordView(row);
      return {
        ...recordSummary(record), notes: typeof record.notes === "string" ? record.notes : undefined,
        value: fieldValue(record.value), unit: fieldValue(record.unit), operator: fieldValue(record.operator),
        referenceRange: fieldValue(record.referenceRange),
        details: Object.fromEntries(Object.entries(editableDetails(record.details)).map(([key, value]) => [key, fieldValue(value)])),
        unconfirmedFacts: legacyFactKeys.filter(key =>
          record.kind === "condition" && key !== "intakeTime" || record.kind === "regimen" && key !== "severity",
        ).flatMap(key => {
          const fact = healthRecordFact(record, key);
          return fact?.unconfirmed ? [fact] : [];
        }),
        importConflict: !!row.import_conflict,
      };
    }
    case "list_lab_groups": {
      const { limit = 20, offset = 0 } = healthAgentTools.list_lab_groups.schema.parse(input);
      const rows = await db`select id,name,position,revision from public.lab_result_groups where user_id=${userId}
        order by position,id limit ${limit + 1} offset ${offset}`;
      return paged(rows, limit, offset);
    }
    case "list_health_events": {
      const { from, to, type, limit = 20, offset = 0 } = healthAgentTools.list_health_events.schema.parse(input);
      if (from) assertCalendarDate(from);
      if (to) assertCalendarDate(to);
      if (from && to && from > to) throw new HttpError(400, "INVALID_RANGE", "Sluttdato må følge startdato.");
      const rows = await db`select id,type,title,start_date,end_date,revision,source,import_conflict
        from public.health_events where user_id=${userId}
          and (${type ?? null}::text is null or type=${type ?? null})
          and (${from ?? null}::date is null or end_date is null or end_date>=${from ?? null})
          and (${to ?? null}::date is null or start_date<=${to ?? null})
        order by start_date desc,id desc limit ${limit + 1} offset ${offset}`;
      return paged(rows.map(eventSummary), limit, offset);
    }
    case "get_health_event": {
      const { eventId } = healthAgentTools.get_health_event.schema.parse(input);
      const [row] = await db`select * from public.health_events where user_id=${userId} and id=${eventId}`;
      if (!row) throw recordNotFound();
      const event = eventView(row);
      return {
        ...eventSummary(row), notes: event.notes,
        symptoms: Array.isArray(event.symptoms) ? event.symptoms.map(({ code, label, severity, notes }) => ({ code, label, severity, notes })) : [],
        factors: event.factors?.map(({ code, label, value, unit, time }) => ({ code, label, value, unit, time })),
        actions: event.actions?.map(({ id, title, details }) => ({ id, title, details })),
      };
    }
    default: throw new HttpError(400, "INVALID_INPUT", "Ugyldig helseverktøy.");
  }
}

async function editableRow(tx: Transaction, userId: string, id: string | undefined, revision: number | undefined, kind: string) {
  if (!id) return undefined;
  const [row] = await tx`select * from public.clinical_records where user_id=${userId} and id=${id} and kind=${kind} for update`;
  if (!row) throw recordNotFound();
  if (row.revision !== revision) throw healthRevisionConflict();
  if (row.import_conflict || row.needs_review || ((kind === "regimen" || kind === "preference") && !row.subtype)) throw importReview();
  return row;
}

async function editableEvent(tx: Transaction, userId: string, id: string, revision: number | undefined) {
  const [row] = await tx`select * from public.health_events where user_id=${userId} and id=${id} for update`;
  if (!row) throw recordNotFound();
  if (row.revision !== revision) throw healthRevisionConflict();
  if (row.import_conflict) throw importReview();
  return eventView(row);
}

function recordDefaults(row: Row | undefined) {
  if (!row) return { notes: "" };
  const current = clinicalRecordView(row);
  return {
    name: current.name, notes: current.notes ?? "",
    ...(current.subtype ? { subtype: current.subtype } : {}),
  };
}

function completed(id: string, revision: number | undefined) {
  return { status: "completed" as const, data: { id, revision } };
}

export async function writeHealthAgentTool(tx: Transaction, userId: string, name: HealthToolName, input: unknown) {
  switch (name) {
    case "create_lab_group": {
      const saved = await createLabGroupTx(tx, userId, healthAgentTools.create_lab_group.schema.parse(input));
      return { status: "completed" as const, data: saved };
    }
    case "rename_lab_group": {
      const { groupId, ...change } = healthAgentTools.rename_lab_group.schema.parse(input);
      const saved = await renameLabGroupTx(tx, userId, groupId, change);
      return { status: "completed" as const, data: saved };
    }
    case "reorder_lab_groups": {
      const groups = await setLabGroupOrderTx(tx, userId, healthAgentTools.reorder_lab_groups.schema.parse(input));
      return { status: "completed" as const, data: { groups } };
    }
    case "save_health_goal":
    case "save_health_preference": {
      const { recordId, expectedRevision, ...change } = healthAgentTools[name].schema.parse(input);
      const { requestId, ...fields } = change;
      const kind = name === "save_health_goal" ? "goal" : "preference";
      const row = await editableRow(tx, userId, recordId, expectedRevision, kind);
      if (row && "subtype" in fields && fields.subtype !== undefined && fields.subtype !== row.subtype) {
        throw new HttpError(400, "INVALID_INPUT", "Typen til en eksisterende preferanse kan ikke endres.");
      }
      if (row && !Object.keys(fields).length) throw new HttpError(400, "INVALID_INPUT", "Oppgi feltene du vil endre.");
      const record = healthRecordInputSchema.parse({ ...recordDefaults(row), ...fields, kind });
      const operation = `health-record:${recordId ?? "create"}`;
      const payload = { input: record, id: recordId ?? null, expectedRevision: expectedRevision ?? null };
      const replay = await labRequestReceipt(tx, userId, requestId, operation, payload);
      if (replay) {
        const [current] = await tx`select id,revision from public.clinical_records where user_id=${userId} and id=${replay.id!}`;
        if (!current) throw recordNotFound();
        return completed(current.id, current.revision);
      }
      const saved = await saveHealthRecordTx(tx, userId, record, recordId, expectedRevision);
      await saveLabReceipt(tx, userId, requestId, operation, payload, saved.id);
      return completed(saved.id, saved.revision);
    }
    case "save_health_event": {
      const { eventId, expectedRevision, requestId, title, startDate, endDate, type } = healthAgentTools.save_health_event.schema.parse(input);
      if (!eventId) {
        const created = await createHealthEventWithInsightsTx(tx, userId, healthEventInputSchema.parse({ requestId, title, startDate, endDate, type }));
        return completed(created.id, created.revision);
      }
      if (title === undefined && startDate === undefined && endDate === undefined && type === undefined) {
        throw new HttpError(400, "INVALID_INPUT", "Oppgi feltene du vil endre.");
      }
      const current = await editableEvent(tx, userId, eventId, expectedRevision);
      const saved = await updateHealthEventWithInsightsTx(tx, userId, eventId, healthEventPatchSchema.parse({
        expectedRevision, requestId, title: title ?? current.title, startDate: startDate ?? current.startDate,
        endDate: endDate === undefined ? current.endDate : endDate, type: type ?? current.type,
        notes: current.notes, symptoms: current.symptoms, factors: current.factors, actions: current.actions,
      }));
      return completed(saved.id, saved.revision);
    }
    default: throw new HttpError(400, "INVALID_INPUT", "Ugyldig skriveverktøy.");
  }
}

const labels = {
  kind: "Type", subtype: "Kategori", name: "Navn", date: "Dato", notes: "Notat", severity: "Alvorlighetsgrad",
  frequency: "Hyppighet", intakeTime: "Inntakstid", startedOn: "Startdato", stoppedOn: "Sluttdato",
  value: "Verdi", dose: "Dose", unit: "Enhet", operator: "Tegn", referenceRange: "Referanseområde", labGroupId: "Prøvegruppe",
} as const;
const kindLabels = { condition: "Tilstand", regimen: "Medisin eller tilskudd", lab: "Prøvesvar" };
const subtypeLabels: Record<string, string> = { medication: "Medisin", supplement: "Kosttilskudd" };

function previewValue(key: keyof typeof labels, value: unknown, groups: Group[]): string {
  if (value == null || value === "") return "Ikke angitt";
  if (typeof value === "number") return String(value);
  if (typeof value !== "string") throw new HttpError(400, "IMPORT_REVIEW_REQUIRED", "Gjennomgå det eksisterende feltet i Helse først.");
  if (key === "labGroupId") {
    const group = groups.find(item => item.id === value);
    if (!group) return value;
    return groups.some(item => item.id !== group.id && item.name === group.name) ? `${group.name} (${group.id})` : group.name;
  }
  if (key === "kind") return kindLabels[value as keyof typeof kindLabels] ?? value;
  if (key === "subtype") return subtypeLabels[value] ?? value;
  if (key === "value" || key === "dose") return JSON.stringify(value);
  return value;
}

async function lockGroups(tx: Transaction, userId: string, ids: (string | null | undefined)[]) {
  const groupIds = [...new Set(ids.filter((id): id is string => !!id))];
  if (!groupIds.length) return [];
  const groups = await tx<Group[]>`select id,name,revision from public.lab_result_groups where user_id=${userId}
    and id in ${tx(groupIds)} order by id for share`;
  if (groups.length !== groupIds.length) throw new HttpError(404, "NOT_FOUND", "Prøvegruppen finnes ikke.");
  return groups;
}

const proposalPayloadSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("record"), recordId: z.uuid().optional(), expectedRevision: z.number().int().positive().optional(),
    record: healthRecordInputSchema,
    groups: z.array(z.strictObject({ id: z.uuid(), name: z.string(), revision: z.number().int().positive() })).max(2),
  }),
  z.strictObject({ operation: z.literal("event"), eventId: z.uuid(), change: healthEventPatchSchema }),
]);

function clinicalOnly(record: z.output<typeof healthRecordInputSchema>) {
  if ((record.kind === "condition" || record.kind === "regimen" || record.kind === "lab") &&
    record.needsReview === undefined && record.reviewedImportConflict === undefined) return record;
  throw new HttpError(400, "INVALID_INPUT", "Forslaget må gjelde en klinisk opplysning.");
}

async function prepareHealthEventProposal(tx: Transaction, userId: string, input: unknown) {
  const { eventId, expectedRevision, requestId, ...patch } = healthAgentTools.propose_health_event_change.schema.parse(input);
  const current = await editableEvent(tx, userId, eventId, expectedRevision);
  const change = healthEventPatchSchema.parse({
    requestId, expectedRevision, title: current.title, type: current.type, startDate: current.startDate, endDate: current.endDate,
    notes: current.notes, symptoms: current.symptoms, factors: current.factors, actions: current.actions, ...patch,
  });
  const fieldNames = { notes: "Notat", symptoms: "Symptomer", factors: "Faktorer", actions: "Tiltak" } as const;
  const render = (value: string | readonly unknown[] | undefined) =>
    value?.length ? typeof value === "string" ? value : JSON.stringify(value, null, 2) : "Ikke angitt";
  const fields: ReviewField[] = (Object.keys(fieldNames) as (keyof typeof fieldNames)[]).flatMap(key => {
    if (patch[key] === undefined) return [];
    const before = current[key];
    const after = change[key];
    return reconciliationDataHash(before ?? []) === reconciliationDataHash(after ?? [])
      ? [] : [{ label: fieldNames[key], before: render(before), after: render(after) }];
  });
  if (!fields.length) throw new HttpError(400, "INVALID_INPUT", "Forslaget endrer ingen opplysninger.");
  fields.push({ label: "Kilde", before: current.source.provider, after: current.source.provider });
  return { payload: { operation: "event" as const, eventId, change }, preview: { title: current.title, fields } };
}

export async function prepareHealthAgentProposal(tx: Transaction, userId: string, input: unknown,
  name: "propose_health_record_change" | "propose_health_event_change" = "propose_health_record_change",
) {
  if (name === "propose_health_event_change") return prepareHealthEventProposal(tx, userId, input);
  const { recordId, expectedRevision, record: patch } = healthAgentTools.propose_health_record_change.schema.parse(input);
  const row = await editableRow(tx, userId, recordId, expectedRevision, patch.kind);
  if (row && patch.kind === "regimen" && patch.subtype !== undefined && patch.subtype !== row.subtype) {
    throw new HttpError(400, "INVALID_INPUT", "Typen til en eksisterende medisin eller et tilskudd kan ikke endres.");
  }
  const record = clinicalOnly(healthRecordInputSchema.parse({ ...recordDefaults(row), ...patch }));
  const previous = row ? clinicalRecordView(row) : undefined;
  const groups = record.kind === "lab" ? await lockGroups(tx, userId, [previous?.labGroupId, record.labGroupId]) : [];
  // Exercise the exact same merge as the persisted write, including validation
  // against a known counterpart when an existing treatment date is omitted.
  const currentData = (row?.data ?? {}) as Record<string, unknown>;
  const updatedData = mergeHealthRecordData(currentData, record);
  const beforeFields: Record<string, unknown> = { ...currentData, ...editableDetails(previous?.details), ...(previous ? {
    kind: previous.kind, subtype: previous.subtype, labGroupId: previous.labGroupId,
    dose: (previous.details?.dose === undefined ? previous.value : previous.details.dose),
  } : {}) };
  const afterFields: Record<string, unknown> = { ...updatedData, ...editableDetails(updatedData.details as ClinicalRecord["details"]), kind: record.kind,
    ...(record.kind === "regimen" ? { subtype: record.subtype } : {}),
    ...(record.kind === "lab" ? { labGroupId: record.labGroupId === undefined ? previous?.labGroupId : record.labGroupId } : {}),
  };
  const keys = Object.keys(row ? patch : record).filter((key): key is keyof typeof labels => key in labels);
  const fields: ReviewField[] = keys.flatMap(key => {
    const legacyFact = previous && legacyFactKeys.some(factKey => factKey === key) && beforeFields[key] === undefined
      ? healthRecordFact(previous, key as HealthRecordFactKey) : null;
    const before = legacyFact ? `${legacyFact.value} (fra eldre kilde)` : previewValue(key, beforeFields[key], groups);
    const after = previewValue(key, afterFields[key], groups);
    return before === after ? [] : [{ label: labels[key], before, after }];
  });
  if (!fields.length) throw new HttpError(400, "INVALID_INPUT", "Forslaget endrer ingen opplysninger.");
  const provider = previous?.source.provider;
  if (provider) fields.push({ label: "Kilde", before: provider, after: provider });
  return { payload: { operation: "record" as const, recordId, expectedRevision, record, groups }, preview: { title: record.name, fields } };
}

export async function applyHealthAgentProposal(tx: Transaction, userId: string, value: unknown, requestId: string) {
  const payload = proposalPayloadSchema.parse(value);
  z.uuid().parse(requestId);
  if (payload.operation === "event") {
    const { eventId, change } = payload;
    await editableEvent(tx, userId, eventId, change.expectedRevision);
    const saved = await updateHealthEventWithInsightsTx(tx, userId, eventId, { ...change, requestId });
    return { id: saved.id, revision: saved.revision };
  }
  const { recordId, expectedRevision, record: proposed, groups } = payload;
  if ((recordId === undefined) !== (expectedRevision === undefined)) throw healthRevisionConflict();
  const record = clinicalOnly(proposed);
  const row = await editableRow(tx, userId, recordId, expectedRevision, record.kind);
  if (row && record.kind === "regimen" && row.subtype !== record.subtype) throw healthRevisionConflict();
  const currentGroups = record.kind === "lab"
    ? await lockGroups(tx, userId, [row?.lab_group_id as string | null | undefined, record.labGroupId])
    : [];
  if (currentGroups.length !== groups.length || currentGroups.some((group, index) =>
    group.id !== groups[index].id || group.revision !== groups[index].revision || group.name !== groups[index].name,
  )) {
    throw healthRevisionConflict();
  }
  const saved = await saveHealthRecordTx(tx, userId, record, recordId, expectedRevision);
  return { id: saved.id, revision: saved.revision };
}
