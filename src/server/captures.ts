import "server-only";
import { z } from "zod";
import type { CaptureView, DailyEntry, EntryInput, EntryKind } from "@/contracts";
import { factorSchema, symptomSchema } from "@/contracts";
import { getDb, type Transaction } from "./db";
import { enqueueJobTx } from "./queue";
import { entryView, saveEntryTx } from "./repository";
import { assertLocalDate,assertCalendarDate, HttpError } from "./validation";
import { entryPlaceContext,registrationContext } from "./registration-context";
import {jsonEqual} from "../lib/json-equal";

export const captureItemSchema = z.object({ id: z.string().uuid(), type: z.enum(["factor", "symptom", "note", "energy", "place", "medical"]), date: z.string().nullable(), kind: z.enum(["day", "night"]).nullable(), label: z.string().max(200), value: z.unknown(), status: z.enum(["saved", "draft", "dismissed"]), clarification: z.string().max(1000).nullable(), recordId: z.string().uuid().nullable().optional() }).strict();
type Item = z.infer<typeof captureItemSchema>;
type Snapshot = DailyEntry & { placeVersionId?: string | null };
export interface CaptureEntryReceipt { entryId: string; date: string; kind: EntryKind; beforeRevision: number; savedRevision: number; beforeSnapshot: Snapshot | null }
const dateString = (value: unknown) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);

export async function getCapture(userId: string, id: string): Promise<CaptureView> {
  const [row] = await getDb()`select * from public.captures where user_id=${userId} and id=${id}`;
  if (!row) throw new HttpError(404, "NOT_FOUND", "Registreringsteksten finnes ikke.");
  const items = await getDb()`select data from public.capture_items where user_id=${userId} and capture_id=${id} order by created_at`;
  return { id: row.id, date: dateString(row.date), kind: row.kind, status: row.status, transcript: row.transcript, items: items.map(i => i.data), error: row.error, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() };
}

export async function createCapture(userId: string, input: { text?: string; date: string; kind: EntryKind; requestId: string; placeId?:string|null;placeVersionId?:string|null;mode?:"draft"|"auto";expectedRevision?:number }, audio?: { bytes: Uint8Array; mimeType: string }) {
  assertCalendarDate(input.date);
  const id = await getDb().begin(async tx => {
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [old] = await tx`select * from public.captures where user_id=${userId} and request_id=${input.requestId}`;
    if (old) return String(old.id);
    const [entry] = await tx`select * from public.daily_entries where user_id=${userId} and date=${input.date} and kind=${input.kind}`;
    if(input.expectedRevision!==undefined&&(entry?.revision??0)!==input.expectedRevision)throw new HttpError(409,"REVISION_CONFLICT","Registreringen er endret. Se den lagrede versjonen før du tolker teksten.");
    const selected=input.placeId===undefined?entry?.place_id??null:input.placeId;
    const proposal=await registrationContext(tx,userId,input.date,input.kind);
    if(proposal.context.source==="ambiguous"&&input.placeId===undefined)throw new HttpError(400,"AMBIGUOUS_PLACE","Velg sted før du tolker teksten.");
    const context=await entryPlaceContext(tx,userId,selected,input.placeVersionId,entry);
    assertLocalDate(input.date,context.timeZone);
    const [row] = await tx`insert into public.captures(user_id,date,kind,request_id,transcript,base_revision,entry_id,context_place_id,context_place_version_id,context_time_zone,mode) values(${userId},${input.date},${input.kind},${input.requestId},${input.text ?? null},${entry?.revision ?? 0},${entry?.id ?? null},${selected},${context.placeVersionId},${context.timeZone},${input.mode??"legacy"}) returning id`;
    if (audio) await tx`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${userId},${row.id},${Buffer.from(audio.bytes)},${audio.mimeType})`;
    await enqueueJobTx(tx,userId,"capture",{captureId:String(row.id),date:input.date,kind:input.kind,referenceTime:new Date().toISOString()},input.requestId);
    return String(row.id);
  });
  return getCapture(userId, id as string);
}

async function captureReceipts(tx: Transaction, userId: string, id: string) {
  const rows = await tx`select result from private.request_receipts where user_id=${userId} and operation=${`capture:${id}`} order by created_at,request_id`;
  return rows.flatMap(row => (row.result.entries ?? []) as CaptureEntryReceipt[]);
}

/** Worker calls this inside withActiveJob, after persisting owned extraction items.
 * No nested transaction. Worker mode never saves an inferred alternative date/kind.
 */
export async function applyCaptureItemsTx(tx: Transaction, userId: string, id: string, rawItems: Item[], requestId: string, options: { worker?: boolean } = {}) {
  const items = z.array(captureItemSchema).max(80).parse(rawItems);
  if (new Set(items.map(item => item.id)).size !== items.length) throw new HttpError(400, "DUPLICATE_CAPTURE_ITEM", "Samme element kan ikke lagres flere ganger.");
  const [profile] = await tx`select * from public.profiles where user_id=${userId} for update`;
  if (!profile) throw new HttpError(404, "ACCOUNT_MISSING", "Kontoen finnes ikke.");
  const [replay] = await tx`select * from private.request_receipts where user_id=${userId} and request_id=${requestId}`;
  if (replay) {
    if (replay.operation !== `capture:${id}`) throw new HttpError(409, "REQUEST_ID_REUSED", "Forespørsels-ID er allerede brukt.");
    return replay.result as { entries: CaptureEntryReceipt[] };
  }
  const [capture] = await tx`select * from public.captures where user_id=${userId} and id=${id} for update`;
  if (!capture) throw new HttpError(404, "NOT_FOUND", "Registreringsteksten finnes ikke.");
  const allowed = options.worker ? ["queued", "transcribing", "extracting", "needs_clarification", "saved"] : ["needs_clarification", "saved"];
  if (!allowed.includes(capture.status)) throw new HttpError(409, "CAPTURE_NOT_READY", "Teksten er ikke ferdig behandlet. Vent litt og prøv igjen.");
  const existing = await tx`select * from public.capture_items where user_id=${userId} and capture_id=${id}`;
  const priorReceipts = await captureReceipts(tx, userId, id);
  const groups = new Map<string, Item[]>();
  for (const item of items) {
    const old = existing.find(row => row.id === item.id);
    if (!old || old.data.type !== item.type) throw new HttpError(400, "INVALID_CAPTURE_ITEM", "Elementet tilhører ikke dette opptaket.");
    if (old.data.status === "saved") {
      if (item.status !== "saved" || item.date !== old.data.date || item.kind !== old.data.kind || !jsonEqual(item.value,old.data.value)) throw new HttpError(409, "EDIT_SAVED_ENTRY", "Endre lagrede opplysninger i registreringen eller bruk angre.");
    } else if (item.status === "saved") {
      if (!item.date || !item.kind) throw new HttpError(400, "AMBIGUOUS_DATE", "Dato og dag/natt må være avklart.");
      assertLocalDate(item.date, capture.context_time_zone??profile.time_zone);
      if (options.worker && (item.date !== dateString(capture.date) || item.kind !== capture.kind)) throw new HttpError(400, "AMBIGUOUS_DATE", "Alternativ dato krever gjennomgang.");
      if (item.type === "medical") throw new HttpError(400, "MEDICAL_REVIEW_REQUIRED", "Medisinske opplysninger må gjennomgås separat.");
      const key = `${item.date}:${item.kind}`;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
  }
  const entries: CaptureEntryReceipt[] = [];
  for (const group of groups.values()) {
    const date = group[0].date!; const kind = group[0].kind!;
    const [current] = await tx`select * from public.daily_entries where user_id=${userId} and date=${date} and kind=${kind} for update`;
    const previous = priorReceipts.filter(r => r.date === date && r.kind === kind).sort((a,b)=>a.savedRevision-b.savedRevision).at(-1);
    const isOriginal = date === dateString(capture.date) && kind === capture.kind;
    const expected = previous?.savedRevision ?? (isOriginal ? capture.base_revision : current?.revision ?? 0);
    if ((current?.revision ?? 0) !== expected) throw new HttpError(409, "REVISION_CONFLICT", "Registreringen er endret siden teksten ble sendt. Se den lagrede versjonen før du fortsetter.");
    const input: EntryInput = { date, kind, note: current?.note ?? "", energy: current?.energy ?? null, quality: current?.quality ?? null, factors: [...(current?.factors ?? [])], symptoms: [...(current?.symptoms ?? [])], placeId: isOriginal&&capture.context_time_zone?capture.context_place_id:current?.place_id??null,placeVersionId:isOriginal&&capture.context_time_zone?capture.context_place_version_id:current?.place_version_id??null, rememberedLater: current?.remembered_later ?? false, expectedRevision: expected, requestId: crypto.randomUUID() };
    for (const item of group) {
      if (item.type === "energy") {const rating=z.number().int().min(1).max(5).parse(item.value);if(kind==="night")input.quality=rating;else input.energy=rating;}
      if (item.type === "note") input.note = [input.note, z.string().min(1).max(8000).parse(item.value)].filter(Boolean).join("\n");
      if (item.type === "factor") input.factors.push(factorSchema.strict().parse(item.value));
      if (item.type === "symptom") input.symptoms.push(symptomSchema.strict().parse(item.value));
      if (item.type === "place") {input.placeId = z.string().uuid().parse(item.value);input.placeVersionId=undefined;}
    }
    const frozenVersion=isOriginal&&!group.some(item=>item.type==="place")&&capture.context_time_zone?capture.context_place_version_id:undefined;
    const saved = await saveEntryTx(tx, userId, input, frozenVersion, {provider:"manual",externalId:`capture:${id}`,label:"KI-registrering"},isOriginal&&!input.placeId&&capture.context_time_zone?{timeZone:capture.context_time_zone,timeZoneSource:current?.time_zone_source??"profile"}:undefined);
    entries.push({ entryId: saved.id, date, kind, beforeRevision: current?.revision ?? 0, savedRevision: saved.revision, beforeSnapshot: current ? { ...entryView(current), placeVersionId: current.place_version_id } : null });
    for (const item of group) item.recordId = saved.id;
  }
  for (const item of items) await tx`update public.capture_items set data=${tx.json(item as never)},updated_at=now() where user_id=${userId} and id=${item.id}`;
  const [remaining] = await tx`select count(*)::int as count from public.capture_items where user_id=${userId} and capture_id=${id} and data->>'status'='draft'`;
  const original = entries.find(entry => entry.date === dateString(capture.date) && entry.kind === capture.kind);
  await tx`update public.captures set status=${remaining.count ? "needs_clarification" : "saved"},saved_revision=${original?.savedRevision ?? capture.saved_revision},entry_id=${original?.entryId ?? capture.entry_id},updated_at=now() where user_id=${userId} and id=${id}`;
  const result = { entries };
  await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${requestId},${`capture:${id}`},${tx.json(result as never)})`;
  return result;
}
export const resolveCaptureTx = applyCaptureItemsTx;
export async function resolveCapture(userId: string, id: string, items: Item[], requestId: string) {
  await getDb().begin(tx => applyCaptureItemsTx(tx, userId, id, items, requestId));
  return getCapture(userId, id);
}

async function cancelCaptureJobsTx(tx: Transaction, userId: string, id: string) {
  const jobs = await tx`update private.jobs set status='cancelled',payload='{}',updated_at=now() where user_id=${userId} and payload->>'captureId'=${id} and status in ('queued','running','failed') returning message_id`;
  for (const job of jobs) if (job.message_id) await tx`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
  await tx`delete from private.capture_audio where user_id=${userId} and capture_id=${id}`;
}

export async function undoCapture(userId: string, id: string, requestId: string) {
  await getDb().begin(async tx => {
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [capture] = await tx`select * from public.captures where user_id=${userId} and id=${id} for update`;
    if (!capture) throw new HttpError(404, "NOT_FOUND", "Registreringsteksten finnes ikke.");
    if (capture.status === "undone") return;
    const receipts = await captureReceipts(tx, userId, id);
    const groups = new Map<string, { first: CaptureEntryReceipt; last: CaptureEntryReceipt }>();
    for (const receipt of receipts) {
      const group=groups.get(receipt.entryId);
      groups.set(receipt.entryId,{first:!group||receipt.beforeRevision<group.first.beforeRevision?receipt:group.first,last:!group||receipt.savedRevision>group.last.savedRevision?receipt:group.last});
    }
    for (const { first, last } of groups.values()) {
      const [current] = await tx`select * from public.daily_entries where user_id=${userId} and id=${last.entryId} for update`;
      if (!current || current.revision !== last.savedRevision) throw new HttpError(409, "REVISION_CONFLICT", "Nyere endringer kan ikke overskrives ved angre.");
      const prior = first.beforeSnapshot;
      const [legacyContext]=first.beforeRevision?await tx`select snapshot_time_zone,snapshot_time_zone_source from public.entry_revisions where user_id=${userId} and entry_id=${first.entryId} and revision=${first.beforeRevision}`:[];
      const zone=prior?.timeZone??legacyContext?.snapshot_time_zone;
      await saveEntryTx(tx, userId, { date: first.date, kind: first.kind, note: prior?.note ?? "", energy: prior?.energy ?? null, quality: prior?.quality ?? null, sleepingArrangement: prior?.sleepingArrangement ?? null, factors: prior?.factors ?? [], symptoms: prior?.symptoms ?? [], placeId: prior?.placeId ?? null, rememberedLater: prior?.rememberedLater ?? false, expectedRevision: current.revision, requestId: crypto.randomUUID() }, prior?.placeVersionId,undefined,zone?{timeZone:zone,timeZoneSource:prior?.timeZoneSource??legacyContext.snapshot_time_zone_source}:undefined);
    }
    await tx`update public.captures set status='undone',updated_at=now() where user_id=${userId} and id=${id}`;
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${requestId},${`capture-undo:${id}`},'{}') on conflict(user_id,request_id) do nothing`;
    await cancelCaptureJobsTx(tx, userId, id);
  });
  return getCapture(userId, id);
}

export async function deleteCapture(userId: string, id: string) {
  await getDb().begin(async tx => {
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [capture] = await tx`select id from public.captures where user_id=${userId} and id=${id} for update`;
    if (!capture) throw new HttpError(404, "NOT_FOUND", "Registreringsteksten finnes ikke.");
    await cancelCaptureJobsTx(tx, userId, id);
    await tx`delete from private.request_receipts where user_id=${userId} and operation in (${`capture:${id}`},${`capture-undo:${id}`})`;
    await tx`delete from public.captures where user_id=${userId} and id=${id}`;
  });
}
