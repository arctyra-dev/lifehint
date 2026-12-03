import { factorSchema, symptomSchema, type CaptureItem, type FactorLog, type SymptomLog, type SleepingArrangement } from "../contracts";
import {jsonEqual} from "../lib/json-equal";

export interface JournalFields { energy:number|null; quality:number|null; sleepingArrangement?:SleepingArrangement|null; note:string; factors:FactorLog[]; symptoms:SymptomLog[]; placeId:string|null }
const same = jsonEqual;
/** Compare the affected field against the draft at submission, not a later server refresh. */
export function mergeJournalSuggestion(current:JournalFields, submitted:JournalFields, item:CaptureItem, overwrite=false):{draft:JournalFields;conflict:boolean} {
  const draft={...current,factors:[...current.factors],symptoms:[...current.symptoms]};
  if(item.type==="medical")return {draft,conflict:true};
  if(item.type==="factor"){
    const parsed=factorSchema.safeParse(item.value);if(!parsed.success)return {draft,conflict:true};
    const value=parsed.data, old=current.factors.find(f=>f.code===value.code), base=submitted.factors.find(f=>f.code===value.code);
    if(!overwrite&&!same(old,value)&&!same(old,base))return {draft,conflict:true};
    draft.factors=[...draft.factors.filter(f=>f.code!==value.code),value];
  } else if(item.type==="symptom"){
    const parsed=symptomSchema.safeParse(item.value);if(!parsed.success)return {draft,conflict:true};
    const value=parsed.data, old=current.symptoms.find(s=>s.code===value.code),base=submitted.symptoms.find(s=>s.code===value.code);
    if(!overwrite&&!same(old,value)&&!same(old,base))return {draft,conflict:true};
    draft.symptoms=[...draft.symptoms.filter(s=>s.code!==value.code),value];
  } else if(item.type==="energy"){
    if(typeof item.value!=="number"||!Number.isInteger(item.value)||item.value<1||item.value>5)return {draft,conflict:true};
    const field=item.kind==="night"?"quality":"energy";
    if(!overwrite&&current[field]!==submitted[field]&&current[field]!==item.value)return {draft,conflict:true};
    draft[field]=item.value;
  } else if(item.type==="note"){
    if(typeof item.value!=="string"||item.value.length>8000)return {draft,conflict:true};
    if(!overwrite&&current.note&&current.note!==item.value)return {draft,conflict:true};
    draft.note=item.value;
  } else if(item.type==="place"){
    if(typeof item.value!=="string")return {draft,conflict:true};
    if(!overwrite&&current.placeId!==submitted.placeId&&current.placeId!==item.value)return {draft,conflict:true};
    draft.placeId=item.value;
  }
  return {draft,conflict:false};
}
