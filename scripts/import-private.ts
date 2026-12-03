import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import postgres from "postgres";
import ExcelJS from "exceljs";
import { z } from "zod";
import type { ClinicalRecord, HealthEvent, SourceRef } from "../src/contracts";
import { LEGACY_SLEEP_SHEET_LAYOUT, parseSleepWorkbook, type LegacyImportResult } from "../src/domain/imports";
import { snapshotInputHash } from "../src/domain/analysis";
import { nonnegative, utcTimestamp, validDate } from "../src/integrations/types";
import { saveEntryTx } from "../src/server/repository";
import { invalidateAndScheduleInsightsTx } from "../src/server/insight-refresh";
import { invalidateHealthEventIntervalTx } from "../src/server/event-jobs";
import { loadLocalEnv } from "./env";
import {prototypeEntityIdentity,redactRetiredPrototypeEnvelope} from '../src/domain/retired-clinical-sources';
import {redactRetiredPrototypeEnvelopesTx} from '../src/server/health-review-retirement';

const MAPPER_VERSION = "private-import-v4";
export const PROTOTYPE_TIME_ZONE_LIMITATION = "Prototype activity timestamps preserve their supplied UTC offset. No recorded IANA location time zone was supplied; Europe/Paris is only the owner's display/analysis frame, not a verified activity location time zone.";
type Db = ReturnType<typeof postgres>;
type Tx = postgres.TransactionSql;
type Provider = "sheet" | "prototype";
type Row = Record<string, unknown>;
export interface PrivateImportBatch { provider: Provider; sourceId: string; requestId: string; inputHash: string; result: LegacyImportResult; healthEvents: HealthEvent[]; collectionCounts?: Record<string, number>; rowReconciliation?: Record<string, unknown>[] }
export interface PrivateImportPlan { version: string; importedAt: string; batches: PrivateImportBatch[] }
interface ImportCounts { raw: number; metrics: number; sleep: number; activities: number; clinical: number; events: number; entries: number; skippedEntries: number }
interface BatchReceipt { provider: Provider; counts: ImportCounts; replayed: boolean }
const digest = (text: string | Buffer) => createHash("sha256").update(text).digest("hex");
const requestUuid = (input: string) => { const hash = digest(input); return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-5${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`; };
const objectSchema = z.record(z.string(), z.unknown());
const source = (externalId: string, importedAt: string): SourceRef => ({ provider: "prototype", externalId, importedAt, knownAt: importedAt });
const cleanSource = (ref: SourceRef) => ({ provider: ref.provider, externalId: ref.externalId, ...(ref.label ? { label: ref.label } : {}) });
const empty = (): LegacyImportResult => ({ metrics: [], sleepSessions: [], entries: [], activities: [], clinicalRecords: [], rawRecords: [], warnings: [], quarantined: [] });
const json = (tx: Tx, value: unknown) => tx.json(JSON.parse(JSON.stringify(value)));
const text = (value: unknown) => typeof value === "string" ? value : "";
const isoDate = (value: unknown): string | null => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null; try { return validDate(value); } catch { return null; } };
const dateText = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

/** CLI development endpoint and explicitly isolated test endpoint only. Never accepts URL overrides. */
export function assertPrivateImportDatabase(value: string, mode: "development" | "test" = "development") {
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || url.port !== (mode === "test" ? "55332" : "55322") || url.pathname !== "/postgres" || url.username !== "postgres" || url.search || url.hash) throw new Error("Private import requires the matching isolated LifeHint loopback database");
}
function clinicalKind(collection: string, row: Row): string {
  if (collection === "profile_goals") return "goal";
  if (["profile_sports", "profile_workout_availability", "nutrition_preferences", "nutrition_targets_daily"].includes(collection)) return "preference";
  if (collection === "injuries_limitations") return "condition";
  if (collection === "health_details") {
    const kind = text(row.detail_type).trim().toLowerCase();
    if (["condition", "diagnosis", "medical_condition", "allergy"].includes(kind)) return "condition";
    if (["medication", "medicine", "supplement", "regimen"].includes(kind)) return "regimen";
    if (["lab", "lab_result", "laboratory", "blood_test"].includes(kind)) return "lab";
  }
  return "archive";
}
function preparePrototype(input: unknown, sourceId: string, importedAt: string): Pick<PrivateImportBatch, "result" | "healthEvents" | "collectionCounts"> {
  const result = empty(); const healthEvents: HealthEvent[] = []; const collectionCounts: Record<string, number> = {};
  result.rawRecords.push({ kind: "prototype_export_envelope", externalId: `${sourceId}:envelope`, payload: input });
  result.warnings.push(PROTOTYPE_TIME_ZONE_LIMITATION);
  const root = objectSchema.parse(input);
  const envelopes = Array.isArray(root.rows) ? root.rows.map((value) => objectSchema.parse(value).export) : [root];
  for (const envelope of envelopes) {
    const collections = objectSchema.parse(envelope);
    for (const [collection, rawRows] of Object.entries(collections)) {
      if (!Array.isArray(rawRows)) { result.quarantined.push({ sourceId: `${sourceId}:${collection}`, reason: "Expected entity array; complete envelope preserved", raw: rawRows }); continue; }
      collectionCounts[collection] = (collectionCounts[collection] ?? 0) + rawRows.length;
      for (const raw of rawRows) {
        const parsed = objectSchema.safeParse(raw);
        if (!parsed.success) { result.quarantined.push({ sourceId: `${sourceId}:${collection}`, reason: "Non-object entity; complete envelope preserved", raw }); continue; }
        const row = parsed.data; const identity = prototypeEntityIdentity(collection, row); const externalId = `${sourceId}:${collection}:${identity}`; const ref = source(externalId, importedAt);
        result.rawRecords.push({ kind: "prototype_entity", externalId, payload: { collection, original: row } });
        if (identity.startsWith("unidentified:")) result.warnings.push(`${externalId}: no primary source ID; content identity retained for review`);
        if (collection === "activities") {
          const rawStart = text(row.start_date_local); const startAt = /(Z|[+-]\d{2}:?\d{2})$/.test(rawStart) ? utcTimestamp(rawStart) : null;
          const seconds = nonnegative(row.elapsed_time_sec); const distance = nonnegative(row.distance_m);
          if (startAt && seconds !== null && Number.isInteger(seconds)) {
            result.activities.push({ id: `prototype:${identity}`, name: text(row.name) || "Importert aktivitet", type: text(row.type) || "unknown", startAt, durationSeconds: seconds, distanceMeters: distance, averageHeartRate: nonnegative(row.average_heartrate), source: ref });
            continue;
          }
          result.warnings.push(`${externalId}: activity retained in archive; absolute time or integer seconds unavailable`);
        }
        const kind = clinicalKind(collection, row);
        if (collection === "health_details" && kind === "archive") result.warnings.push(`${externalId}: unrecognized health detail classification; no inference made`);
        const date = isoDate(row.started_on ?? row.onset_date ?? row.start_date ?? row.date);
        const name = text(row.name) || text(row.tag) || text(row.item) || text(row.exercise_name) || text(row.condition) || text(row.sport) || text(row.illness_type) || collection;
        let value: ClinicalRecord["value"] = typeof row.dose_value === "number" ? row.dose_value : typeof row.value === "number" || typeof row.value === "string" ? row.value : null;
        let operator = typeof row.operator === "string" ? row.operator : null;
        if (typeof value === "string") { const match = /^(<=|>=|<|>|≤|≥)\s*(\d+(?:[.,]\d+)?)$/.exec(value.trim()); if (match) { operator = match[1]; value = Number(match[2].replace(",", ".")); } }
        result.clinicalRecords.push({ id: `prototype:${collection}:${identity}`, kind, name, value, unit: text(row.dose_unit) || text(row.unit) || null, operator, date, notes: text(row.notes) || text(row.note), source: ref, details: { collection, original: row, frequency: row.frequency ?? null, datesUnconfirmed: !date } });
        if (collection === "illness_episode" && date) {
          const endDate = isoDate(row.recovery_date);
          if (!endDate || endDate >= date) healthEvents.push({ id: `prototype:${identity}`, type: "illness", title: name, startDate: date, endDate, notes: text(row.notes), source: ref });
          else result.warnings.push(`${externalId}: invalid event interval retained only in source/archive`);
        }
      }
    }
  }
  return { result, healthEvents, collectionCounts };
}
export async function preparePrivateImports(input: { sheetBuffer: ExcelJS.Buffer | Buffer | Uint8Array | ArrayBuffer; prototypeInput: unknown; importedAt?: string }): Promise<PrivateImportPlan> {
  const importedAt = input.importedAt ?? new Date().toISOString(); z.iso.datetime({ offset: true }).parse(importedAt);
  const sheetId = "legacy-sleep-2026"; const prototypeId = "legacy-prototype";
  const sheet = await parseSleepWorkbook(input.sheetBuffer, { sourceId: sheetId, importedAt, ...LEGACY_SLEEP_SHEET_LAYOUT });
  const workbookBytes = input.sheetBuffer instanceof ArrayBuffer ? Buffer.from(input.sheetBuffer) : Buffer.from(input.sheetBuffer as Uint8Array);
  sheet.rawRecords.unshift({ kind: "sleep_workbook_archive", externalId: `${sheetId}:workbook`, payload: { format: "xlsx", encoding: "base64", bytes: workbookBytes.toString("base64"), sha256: digest(workbookBytes) }, timeZone: "Europe/Paris" });
  for (const item of sheet.quarantined) sheet.rawRecords.push({ kind: "quarantined_sheet_value", externalId: `${item.sourceId}:quarantine`, payload: item, timeZone: "Europe/Paris" });
  const workbook = new ExcelJS.Workbook(); await workbook.xlsx.load(input.sheetBuffer as ExcelJS.Buffer);
  const rowReconciliation: Record<string, unknown>[] = [];
  workbook.worksheets[0].eachRow((row, index) => {
    const rowId = `${sheetId}:${workbook.worksheets[0].name}:row:${index}`;
    const matches = (id: string | undefined) => !!id && (id === rowId || id.startsWith(`${rowId}:`));
    const metrics = sheet.metrics.filter((metric) => matches(metric.source.externalId)).length;
    const sleep = sheet.sleepSessions.filter((value) => matches(value.source.externalId)).length;
    const entries = sheet.entries.filter((value) => matches(value.source.externalId)).length;
    const quarantined = sheet.quarantined.filter((value) => matches(value.sourceId)).length;
    rowReconciliation.push({ row: index, sourceId: rowId, cellCount: row.actualCellCount, metrics, sleep, entries, quarantined, status: index === 1 ? "header" : metrics || sleep || entries ? "normalized" : quarantined ? "unresolved_source_row" : "template_or_empty_no_observations", archivedInOriginalWorkbook: true });
  });
  const prototype = preparePrototype(input.prototypeInput, prototypeId, importedAt);
  const makeBatch = (provider: Provider, sourceId: string, result: LegacyImportResult, healthEvents: HealthEvent[], collectionCounts?: Record<string, number>): PrivateImportBatch => {
    const inputHash = snapshotInputHash(result.rawRecords);
    return { provider, sourceId, result, healthEvents, collectionCounts, inputHash, requestId: requestUuid(`${MAPPER_VERSION}:${provider}:${inputHash}`) };
  };
  return { version: MAPPER_VERSION, importedAt, batches: [{ ...makeBatch("sheet", sheetId, sheet, []), rowReconciliation }, makeBatch("prototype", prototypeId, prototype.result, prototype.healthEvents, prototype.collectionCounts)] };
}
async function provenance(tx: Tx, ownerId: string, runId: string, rawId: string | undefined, table: string, targetId: string) {
  await tx`insert into public.provenance(user_id,import_run_id,raw_record_id,target_table,target_id,data) values(${ownerId},${runId},${rawId ?? null},${table},${targetId},'{}')`;
}
async function placeForEntry(tx: Tx, ownerId: string, name: string) {
  const [old] = await tx`select id,version from public.places where user_id=${ownerId} and name=${name} and latitude is null and longitude is null and time_zone='Europe/Paris' order by created_at limit 1`;
  const [place] = old ? [old] : await tx`insert into public.places(user_id,name,time_zone,favorite) values(${ownerId},${name},'Europe/Paris',false) returning id,version`;
  await tx`insert into public.place_versions(user_id,place_id,version,data) values(${ownerId},${place.id},${place.version},${json(tx, { name, latitude: null, longitude: null, timeZone: "Europe/Paris" })}) on conflict(user_id,place_id,version) do nothing`;
  return String(place.id);
}
export async function persistPrivateImports(db: Db, ownerId: string, plan: PrivateImportPlan): Promise<BatchReceipt[]> {
  const receipts: BatchReceipt[] = [];
  for (const batch of plan.batches) {
    const receipt = await db.begin(async (tx): Promise<BatchReceipt> => {
      const [profile] = await tx`select user_id,is_demo,time_zone from public.profiles where user_id=${ownerId} for update`;
      if (!profile || profile.is_demo) throw new Error("Private imports require the trusted non-demo owner profile");
      const [replay] = await tx`select result from private.request_receipts where user_id=${ownerId} and request_id=${batch.requestId} and operation='private_import'`;
      if (replay) return { ...replay.result as BatchReceipt, replayed: true };
      const [run] = await tx`insert into public.import_runs(user_id,source_provider,request_id,status,data) values(${ownerId},${batch.provider},${batch.requestId},'running',${json(tx, { version: plan.version, inputHash: batch.inputHash, sourceId: batch.sourceId })}) on conflict(user_id,request_id) do update set status='running' returning id`;
      const counts: ImportCounts = { raw: 0, metrics: 0, sleep: 0, activities: 0, clinical: 0, events: 0, entries: 0, skippedEntries: 0 }; const rawIds = new Map<string, string>();
      const retired=new Set((await tx`select external_id from private.clinical_source_retirements where user_id=${ownerId} and source_provider=${batch.provider}`).map(row=>String(row.external_id)));
      // A retired clinical copy can share evidence with a retained normalized
      // record. Its raw source and full source envelope must remain available.
      const shared=new Set((await tx`select distinct r.external_id from public.raw_records r join public.provenance p on p.user_id=r.user_id and p.raw_record_id=r.id where r.user_id=${ownerId} and r.source_provider=${batch.provider} and p.target_table<>'clinical_records'`).map(row=>String(row.external_id)));
      for(const ref of [...batch.result.metrics,...batch.result.sleepSessions,...batch.result.activities,...batch.result.entries,...batch.healthEvents])if(ref.source.externalId)shared.add(ref.source.externalId);
      const exclusive=new Set([...retired].filter(id=>!shared.has(id)));
      const rawKnowledge = new Map<string, { importedAt: string; knownAt: string }>();
      const changedDates = new Set<string>();
      for (const raw of batch.result.rawRecords) {
        if(exclusive.has(raw.externalId))continue;
        const retainedRaw=batch.provider==='prototype'?redactRetiredPrototypeEnvelope(raw,exclusive):raw;
        const [saved] = await tx`insert into public.raw_records(user_id,source_provider,external_id,data,observed_at,imported_at,known_at) values(${ownerId},${batch.provider},${raw.externalId},${json(tx, retainedRaw)},${raw.observedAt ?? null},${plan.importedAt},${plan.importedAt}) on conflict(user_id,source_provider,external_id) do update set data=excluded.data,observed_at=excluded.observed_at returning id,imported_at,to_char(known_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as known_iso`;
        rawIds.set(raw.externalId, String(saved.id)); counts.raw++;
        rawKnowledge.set(raw.externalId, { importedAt: new Date(saved.imported_at).toISOString(), knownAt: String(saved.known_iso) });
      }
      if(batch.provider==='prototype')await redactRetiredPrototypeEnvelopesTx(tx,ownerId,exclusive);
      for (const metric of batch.result.metrics) {
        const [prior] = await tx`select date,known_at::text as knowledge_version from public.daily_metrics where user_id=${ownerId} and source_provider=${batch.provider} and external_id=${metric.source.externalId!} and code=${metric.code}`;
        const [saved] = await tx`insert into public.daily_metrics(user_id,date,code,value,unit,label,data,source,source_provider,external_id,observed_at,local_time_zone,imported_at,known_at) values(${ownerId},${metric.date},${metric.code},${metric.value},${metric.unit},${metric.label},${json(tx, { quality: metric.quality })},${json(tx, cleanSource(metric.source))},${batch.provider},${metric.source.externalId!},null,'Europe/Paris',${plan.importedAt},${plan.importedAt}) on conflict(user_id,source_provider,external_id,code) do update set date=excluded.date,value=excluded.value,unit=excluded.unit,label=excluded.label,data=excluded.data,source=excluded.source returning id,known_at::text as knowledge_version`;
        await provenance(tx, ownerId, run.id, rawIds.get(metric.source.externalId!), "daily_metrics", saved.id); counts.metrics++;
        if (!prior || prior.knowledge_version !== saved.knowledge_version) { changedDates.add(metric.date); if (prior) changedDates.add(dateText(prior.date)); }
      }
      for (const sleep of batch.result.sleepSessions) {
        const [prior] = await tx`select night_date,known_at::text as knowledge_version from public.sleep_sessions where user_id=${ownerId} and source_provider=${batch.provider} and external_id=${sleep.source.externalId!}`;
        const [saved] = await tx`insert into public.sleep_sessions(user_id,night_date,start_at,end_at,duration_seconds,score,data,source,source_provider,external_id,local_time_zone,imported_at,known_at) values(${ownerId},${sleep.nightDate},${sleep.startAt},${sleep.endAt},${sleep.durationSeconds},${sleep.score},${json(tx, { deepSeconds: sleep.deepSeconds, lightSeconds: sleep.lightSeconds, remSeconds: sleep.remSeconds, awakeSeconds: sleep.awakeSeconds })},${json(tx, cleanSource(sleep.source))},${batch.provider},${sleep.source.externalId!},'Europe/Paris',${plan.importedAt},${plan.importedAt}) on conflict(user_id,source_provider,external_id) do update set night_date=excluded.night_date,start_at=excluded.start_at,end_at=excluded.end_at,duration_seconds=excluded.duration_seconds,score=excluded.score,data=excluded.data,source=excluded.source returning id,known_at::text as knowledge_version`;
        await provenance(tx, ownerId, run.id, rawIds.get(sleep.source.externalId!), "sleep_sessions", saved.id); counts.sleep++;
        if (!prior || prior.knowledge_version !== saved.knowledge_version) { changedDates.add(sleep.nightDate); if (prior) changedDates.add(dateText(prior.night_date)); }
      }
      for (const activity of batch.result.activities) {
        const [prior] = await tx`select (start_at at time zone local_time_zone)::date as date,known_at::text as knowledge_version from public.activities where user_id=${ownerId} and source_provider=${batch.provider} and external_id=${activity.source.externalId!}`;
        const [saved] = await tx`insert into public.activities(user_id,start_at,name,type,duration_seconds,distance_meters,data,source,source_provider,external_id,local_time_zone,imported_at,known_at) values(${ownerId},${activity.startAt},${activity.name},${activity.type},${activity.durationSeconds},${activity.distanceMeters},${json(tx, { averageHeartRate: activity.averageHeartRate, timeZoneRole: "owner_display_frame", recordedTimeZone: null })},${json(tx, cleanSource(activity.source))},${batch.provider},${activity.source.externalId!},'Europe/Paris',${plan.importedAt},${plan.importedAt}) on conflict(user_id,source_provider,external_id) do update set start_at=excluded.start_at,name=excluded.name,type=excluded.type,duration_seconds=excluded.duration_seconds,distance_meters=excluded.distance_meters,data=excluded.data,source=excluded.source returning id,known_at::text as knowledge_version,(start_at at time zone local_time_zone)::date as date`;
        await provenance(tx, ownerId, run.id, rawIds.get(activity.source.externalId!), "activities", saved.id); counts.activities++;
        if (!prior || prior.knowledge_version !== saved.knowledge_version) { changedDates.add(dateText(saved.date)); if (prior) changedDates.add(dateText(prior.date)); }
      }
      for (const record of batch.result.clinicalRecords) {
        if(retired.has(record.source.externalId!))continue;
        const data = { ...record, source: cleanSource(record.source) };
        const [prior] = await tx`select id,kind,data,manual_override,import_conflict,data->>'date' as date,known_at::text as knowledge_version from public.clinical_records where user_id=${ownerId} and source_provider=${batch.provider} and external_id=${record.source.externalId!} for update`;
        // Compare source against its last imported version, not the corrected
        // current record. Existing source_revisions retain both prior proposals
        // and the source state immediately before the first manual correction.
        let baseline:unknown=prior&&!prior.manual_override?{kind:prior.kind,data:prior.data}:prior?.import_conflict;
        if(prior?.manual_override&&!baseline){
          const revisions=await tx`select before_record,after_record from public.source_revisions where user_id=${ownerId} and record_table='clinical_records' and record_id=${prior.id} order by known_at desc,id desc`;
          baseline=revisions.find(revision=>revision.after_record.import_conflict)?.after_record.import_conflict;
          if(!baseline){const correction=revisions.find(revision=>!revision.before_record.manual_override&&revision.after_record.manual_override);if(correction)baseline={kind:correction.before_record.kind,data:correction.before_record.data};}
        }
        const sourceChanged=!baseline||snapshotInputHash([baseline])!==snapshotInputHash([{kind:record.kind,data}]);
        const [saved] = await tx`insert into public.clinical_records(user_id,kind,data,source_provider,external_id,known_at) values(${ownerId},${record.kind},${json(tx, data)},${batch.provider},${record.source.externalId!},${plan.importedAt}) on conflict(user_id,source_provider,external_id) do update set
          kind=case when clinical_records.manual_override then clinical_records.kind else excluded.kind end,
          data=case when clinical_records.manual_override then clinical_records.data else excluded.data end,
          needs_review=case when clinical_records.manual_override and ${sourceChanged} then true else clinical_records.needs_review end,
          import_conflict=case when clinical_records.manual_override and ${sourceChanged} then jsonb_build_object('kind',excluded.kind,'data',excluded.data) else clinical_records.import_conflict end
          returning id,known_at::text as knowledge_version`;
        await provenance(tx, ownerId, run.id, rawIds.get(record.source.externalId!), "clinical_records", saved.id); counts.clinical++;
        if (!prior || prior.knowledge_version !== saved.knowledge_version) { if (isoDate(record.date)) changedDates.add(record.date!); if (prior && isoDate(prior.date)) changedDates.add(prior.date); }
      }
      for (const event of batch.healthEvents) {
        const [old] = await tx`select *,start_date::text as start_date,end_date::text as end_date from public.health_events where user_id=${ownerId} and source->>'provider'=${batch.provider} and source->>'externalId'=${event.source.externalId!} order by created_at,id limit 1 for update`;
        const knowledge = rawKnowledge.get(event.source.externalId!); if (!knowledge) throw new Error("Event source knowledge is missing");
        const eventSource = { ...cleanSource(event.source), importedAt: knowledge.importedAt, knownAt: knowledge.knownAt };
        const incoming={type:event.type,title:event.title,startDate:event.startDate,endDate:event.endDate,notes:event.notes,symptoms:event.symptoms??[],factors:event.factors??[],actions:event.actions??[]};
        const baseline=old?.source_baseline??(old?{type:old.type,title:old.title,startDate:old.start_date,endDate:old.end_date,notes:old.notes,symptoms:old.symptoms??[],factors:old.factors??[],actions:old.actions??[]}:null);
        const sourceChanged=!baseline||snapshotInputHash([baseline])!==snapshotInputHash([incoming]);
        const protectedEdit=Boolean(old?.manual_override);
        // Compare incoming source with its frozen last imported version. Neither
        // identical replay nor changed source replaces an owner's correction.
        const newConflict=protectedEdit&&sourceChanged&&snapshotInputHash([old.import_conflict])!==snapshotInputHash([incoming]);
        const changed=!old||(!protectedEdit&&sourceChanged);
        const [saved] = !old ? await tx`insert into public.health_events(user_id,type,title,start_date,end_date,notes,symptoms,factors,actions,source,source_baseline) values(${ownerId},${event.type},${event.title},${event.startDate},${event.endDate},${event.notes},${json(tx,incoming.symptoms)},${json(tx,incoming.factors)},${json(tx,incoming.actions)},${json(tx,eventSource)},${json(tx,incoming)}) returning id`
          : newConflict ? await tx`update public.health_events set import_conflict=${json(tx,incoming)} where user_id=${ownerId} and id=${old.id} returning id`
          : changed ? await tx`update public.health_events set type=${event.type},title=${event.title},start_date=${event.startDate},end_date=${event.endDate},notes=${event.notes},symptoms=${json(tx,incoming.symptoms)},factors=${json(tx,incoming.factors)},actions=${json(tx,incoming.actions)},source=${json(tx,eventSource)},source_baseline=${json(tx,incoming)},updated_at=now() where user_id=${ownerId} and id=${old.id} and source->>'provider'=${batch.provider} and source->>'externalId'=${event.source.externalId!} returning id` : [old];
        await provenance(tx, ownerId, run.id, rawIds.get(event.source.externalId!), "health_events", saved.id); counts.events++;
        if (changed) {
          const today = new Intl.DateTimeFormat("sv-SE", { timeZone: profile.time_zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
          // Scan the old and new contexts separately; the gap between moved
          // closed events does not belong to either interval.
          if(old)await invalidateHealthEventIntervalTx(tx,ownerId,old.start_date,old.end_date,today);
          await invalidateHealthEventIntervalTx(tx,ownerId,event.startDate,event.endDate,today);
        }
      }
      for (const entry of batch.result.entries) {
        const [old] = await tx`select id from public.daily_entries where user_id=${ownerId} and date=${entry.date} and kind=${entry.kind} for update`;
        if (old) { counts.skippedEntries++; continue; } // Existing journal is never overwritten, including edited prior imports.
        const entryRequest = requestUuid(`${batch.requestId}:entry:${entry.externalId}`);
        const placeId = entry.placeText ? await placeForEntry(tx, ownerId, entry.placeText) : null;
        const saved = await saveEntryTx(tx, ownerId, { date: entry.date, kind: entry.kind, note: entry.note, factors: entry.factors, symptoms: [], placeId, rememberedLater: true, requestId: entryRequest });
        const entrySource = cleanSource(entry.source);
        await tx`update public.daily_entries set source=${json(tx, entrySource)} where user_id=${ownerId} and id=${saved.id}`;
        await tx`update public.entry_revisions set snapshot=jsonb_set(snapshot,'{source}',${json(tx, entrySource)}) where user_id=${ownerId} and entry_id=${saved.id} and request_id=${entryRequest}`;
        await provenance(tx, ownerId, run.id, rawIds.get(entry.source.externalId!), "daily_entries", saved.id); counts.entries++;
      }
      for (const date of [...changedDates].sort()) await invalidateAndScheduleInsightsTx(tx, ownerId, date);
      const result: BatchReceipt = { provider: batch.provider, counts, replayed: false };
      await tx`update public.import_runs set status='succeeded',data=${json(tx, { version: plan.version, inputHash: batch.inputHash, counts, warnings: batch.result.warnings, quarantined: batch.result.quarantined.length })} where user_id=${ownerId} and id=${run.id}`;
      await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${ownerId},${batch.requestId},'private_import',${json(tx, result)})`;
      return result;
    });
    receipts.push(receipt as BatchReceipt);
  }
  return receipts;
}
async function resolveOwner(admin: SupabaseClient, db: Db, ownerEmail: string): Promise<string> {
  const email = z.email().parse(ownerEmail.trim().toLowerCase());
  let ownerId: string | undefined;
  for (let page = 1; page <= 20; page++) {
    const listed = await admin.auth.admin.listUsers({ page, perPage: 1000 }); if (listed.error) throw new Error("Owner lookup failed");
    ownerId = listed.data.users.find((user) => user.email?.toLowerCase() === email)?.id;
    if (ownerId || listed.data.users.length < 1000) break;
  }
  if (!ownerId) {
    const created = await admin.auth.admin.createUser({ email, email_confirm: true });
    if (created.error || !created.data.user) throw new Error("Owner creation failed");
    ownerId = created.data.user.id;
  }
  await db`insert into public.profiles(user_id,display_name,time_zone,is_demo) values(${ownerId},'Eier','Europe/Oslo',false) on conflict(user_id) do nothing`;
  const [profile] = await db`select is_demo from public.profiles where user_id=${ownerId}`;
  if (!profile || profile.is_demo) throw new Error("Configured owner cannot be a demo identity");
  return ownerId;
}
export async function runPrivateImport(args = process.argv.slice(2)) {
  if (args.some((arg) => !["--dry-run", "--apply", "--repeat-check"].includes(arg)) || (args.includes("--dry-run") && args.includes("--apply")) || (args.includes("--repeat-check") && !args.includes("--apply"))) throw new Error("Use --dry-run or --apply [--repeat-check]");
  const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
  loadLocalEnv(root);
  if (!/^project_id\s*=\s*"lifehint-local"/m.test(readFileSync(resolve(root, "supabase/config.toml"), "utf8"))) throw new Error("Unexpected local project configuration");
  const databaseUrl = process.env.DATABASE_URL; if (!databaseUrl) throw new Error("Local database configuration missing"); assertPrivateImportDatabase(databaseUrl);
  const privateDir = resolve(root, ".local/imports"); mkdirSync(privateDir, { recursive: true, mode: 0o700 });
  const plan = await preparePrivateImports({ sheetBuffer: readFileSync(resolve(privateDir, "sleep-2026.xlsx")), prototypeInput: JSON.parse(readFileSync(resolve(privateDir, "prototype-export.json"), "utf8")) });
  const summary = plan.batches.map((batch) => ({ provider: batch.provider, raw: batch.result.rawRecords.length, metrics: batch.result.metrics.length, sleep: batch.result.sleepSessions.length, activities: batch.result.activities.length, clinical: batch.result.clinicalRecords.length, events: batch.healthEvents.length, entries: batch.result.entries.length, warnings: batch.result.warnings.length, quarantined: batch.result.quarantined.length }));
  const report: Record<string, unknown> = { version: plan.version, importedAt: plan.importedAt, mode: args.includes("--apply") ? "apply" : "dry-run", summary, details: plan.batches.map((batch) => ({ provider: batch.provider, sourceId: batch.sourceId, requestId: batch.requestId, inputHash: batch.inputHash, collectionCounts: batch.collectionCounts, rowReconciliation: batch.rowReconciliation, warnings: batch.result.warnings, quarantined: batch.result.quarantined })) };
  writeFileSync(resolve(privateDir, "import-private-dry-run.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
  if (args.includes("--apply")) {
    const apiUrl = process.env.NEXT_PUBLIC_SUPABASE_URL; const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY; const ownerEmail = process.env.LIFEHINT_OWNER_EMAIL;
    if (!apiUrl || !serviceKey || !ownerEmail) throw new Error("Trusted local owner/auth configuration missing");
    const api = new URL(apiUrl); if (!["localhost", "127.0.0.1", "[::1]"].includes(api.hostname) || api.port !== "55321") throw new Error("Owner creation requires matching LifeHint loopback auth");
    const db = postgres(databaseUrl, { max: 1, prepare: false });
    try {
      const admin = createClient(apiUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } }); const ownerId = await resolveOwner(admin, db, ownerEmail);
      const receipts = await persistPrivateImports(db, ownerId, plan); report.receipts = receipts;
      if (args.includes("--repeat-check")) { const replay = await persistPrivateImports(db, ownerId, plan); if (!replay.every((receipt) => receipt.replayed)) throw new Error("Import replay validation failed"); report.repeatCheck = { succeeded: true, receipts: replay }; }
      writeFileSync(resolve(privateDir, "import-private-applied.json"), JSON.stringify(report, null, 2), { mode: 0o600 });
    } finally { await db.end(); }
  }
  console.log(JSON.stringify({ mode: report.mode, summary, applied: args.includes("--apply"), repeatChecked: !!report.repeatCheck }));
  return report;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runPrivateImport().catch(() => { console.error("Private import failed. Inspect the ignored import reports and matching local configuration; no private values were printed."); process.exitCode = 1; });
