import "server-only";
import type {DailyEntry,EntryInput,CaptureItem} from "@/contracts";
import type {Transaction} from "./db";
import {HttpError} from "./validation";
import {jsonEqual as equal} from "../lib/json-equal";
const dateText=(v:unknown)=>v instanceof Date?v.toISOString().slice(0,10):String(v).slice(0,10);

/** Validate the actual stored item and frozen context before accepting its receipt. */
export async function validateCaptureRefsTx(tx:Transaction,userId:string,input:EntryInput,context:{timeZone:string;placeVersionId:string|null}) {
  const ids=new Set<string>();
  for(const ref of input.captureRefs??[]){
    if(ids.has(ref.captureId))throw new HttpError(400,"DUPLICATE_CAPTURE","Samme tekst er oppgitt flere ganger.");
    ids.add(ref.captureId);
    const [capture]=await tx`select * from public.captures where user_id=${userId} and id=${ref.captureId} for update`;
    if(!capture)throw new HttpError(404,"NOT_FOUND","Registreringsteksten finnes ikke.");
    const rows=await tx`select id,data from public.capture_items where user_id=${userId} and capture_id=${ref.captureId}`;
    const expected=capture.saved_revision??capture.base_revision;
    const [receiptContext]=capture.saved_revision?await tx`select snapshot from public.entry_revisions where user_id=${userId} and entry_id=${capture.entry_id} and revision=${capture.saved_revision}`:[];
    const priorContext=receiptContext?.snapshot as DailyEntry|undefined;
    const reviewedPlace=rows.some(row=>ref.itemIds.includes(row.id)&&row.data.type==="place"&&row.data.status==="draft"&&row.data.date===input.date&&row.data.kind===input.kind&&row.data.value===input.placeId);
    const sameContext=(priorContext?.timeZone??capture.context_time_zone)===context.timeZone&&(priorContext?priorContext.placeId??null:capture.context_place_id)===(input.placeId??null)&&(priorContext?priorContext.placeVersionId??null:capture.context_place_version_id)===context.placeVersionId;
    if(!["needs_clarification","saved"].includes(capture.status)||dateText(capture.date)!==input.date||capture.kind!==input.kind||expected!==(input.expectedRevision??0)||(!sameContext&&!reviewedPlace))throw new HttpError(409,"CAPTURE_CONTEXT_CHANGED","Dato, sted eller registrering er endret siden teksten ble sendt. Tolk teksten på nytt i riktig registrering.");
    if(new Set(ref.itemIds).size!==ref.itemIds.length)throw new HttpError(400,"DUPLICATE_CAPTURE_ITEM","Samme forslag er valgt flere ganger.");
    for(const id of ref.itemIds){
      const item=rows.find(r=>r.id===id)?.data as CaptureItem|undefined;
      if(!item)throw new HttpError(400,"INVALID_CAPTURE_ITEM","Forslaget tilhører ikke teksten.");
      let included=false;
      if(item.date===input.date&&item.kind===input.kind&&item.status==="draft"){
        if(item.type==="factor")included=input.factors.some(v=>equal(v,item.value));
        if(item.type==="symptom")included=input.symptoms.some(v=>equal(v,item.value));
        if(item.type==="note")included=input.note===item.value;
        if(item.type==="energy")included=(input.kind==="night"?input.quality:input.energy)===item.value;
        if(item.type==="place")included=input.placeId===item.value;
      }
      if(!included)throw new HttpError(409,"CAPTURE_DRAFT_CHANGED","Et valgt KI-forslag er endret eller krever egen avklaring. Kontroller forslaget før lagring.");
    }
  }
}

export async function recordCaptureSaveTx(tx:Transaction,userId:string,input:EntryInput,saved:DailyEntry,before:DailyEntry|null){
  for(const ref of input.captureRefs??[]){
    for(const id of ref.itemIds){
      await tx`update public.capture_items set data=jsonb_set(jsonb_set(data,'{status}','"saved"'::jsonb),'{recordId}',to_jsonb(${saved.id}::text)),updated_at=now() where user_id=${userId} and capture_id=${ref.captureId} and id=${id}`;
    }
    const [remaining]=await tx`select count(*)::int as count from public.capture_items where user_id=${userId} and capture_id=${ref.captureId} and data->>'status'='draft'`;
    await tx`update public.captures set status=${remaining.count?"needs_clarification":"saved"},entry_id=${saved.id},saved_revision=${saved.revision},updated_at=now() where user_id=${userId} and id=${ref.captureId}`;
    const receipt={entries:[{entryId:saved.id,date:input.date,kind:input.kind,beforeRevision:before?.revision??0,savedRevision:saved.revision,beforeSnapshot:before}]};
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${userId},${crypto.randomUUID()},${`capture:${ref.captureId}`},${tx.json(receipt as never)})`;
  }
}
