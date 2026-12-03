"use client";

import { useState } from "react";
import { toast } from "sonner";
import type { ClinicalRecord,HealthGoalCategory,HealthPreferenceStance,HealthPreferencePriority } from "@/contracts";
import { api,RequestError } from "@/lib/api-client";
import { goalCategorySchema,preferenceStanceSchema,preferencePrioritySchema } from "@/domain/health-records";
import { FieldSet,FieldLegend } from "@/components/ui/field";
import { ToggleGroup,ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import { useDraftGuard } from "@/components/navigation-guard";
import type { HealthRecordDetail } from "@/components/health-record-editor";
import styles from "./health-profile.module.css";

export const goalOptions=[{value:"training",label:"Treningsmål"},{value:"nutrition",label:"Kostholdsmål"},{value:"weight",label:"Vektmål"},{value:"other",label:"Andre mål"}] as const;
export const stanceOptions=[{value:"prefer",label:"Foretrekker"},{value:"avoid",label:"Unngår"}] as const;
export const priorityOptions=[{value:"high",label:"Høy"},{value:"normal",label:"Normal"},{value:"low",label:"Lav"}] as const;
export function explicitGoalCategory(record:ClinicalRecord):HealthGoalCategory|null {const parsed=goalCategorySchema.safeParse(record.details?.goalCategory);return parsed.success?parsed.data:null;}
export function explicitPreferenceMetadata(record:ClinicalRecord):{preferenceStance:HealthPreferenceStance|null;preferencePriority:HealthPreferencePriority|null}{
  const stance=preferenceStanceSchema.safeParse(record.details?.preferenceStance),priority=preferencePrioritySchema.safeParse(record.details?.preferencePriority);
  return {preferenceStance:stance.success?stance.data:null,preferencePriority:priority.success?priority.data:null};
}
export function HealthMetadataSummary({record}:{record:ClinicalRecord}){
  if(record.kind==="goal")return <p className="subtle">Måltype: {goalOptions.find(option=>option.value===explicitGoalCategory(record))?.label??"Ikke kategorisert"}</p>;
  if(record.kind!=="preference")return null;
  const metadata=explicitPreferenceMetadata(record);
  return <p className="subtle">Holdning: {stanceOptions.find(option=>option.value===metadata.preferenceStance)?.label??"Uavklart"}. Prioritet: {priorityOptions.find(option=>option.value===metadata.preferencePriority)?.label??"Uavklart"}.</p>;
}
export function HealthMetadataOptions({label,value,onChange,options,unknownLabel="Uavklart",disabled=false}:{label:string;value:string;onChange:(value:string)=>void;options:ReadonlyArray<{value:string;label:string}>;unknownLabel?:string;disabled?:boolean}){
  return <FieldSet><FieldLegend>{label}</FieldLegend><ToggleGroup type="single" variant="outline" spacing={2} value={value} disabled={disabled} onValueChange={next=>{if(next)onChange(next);}} aria-label={label} className={styles.choices}>{[...options,{value:"unknown",label:unknownLabel}].map(option=><ToggleGroupItem key={option.value} value={option.value} type="button">{option.label}</ToggleGroupItem>)}</ToggleGroup></FieldSet>;
}
type Choice={field:"preferenceStance";value:HealthPreferenceStance|null}|{field:"preferencePriority";value:HealthPreferencePriority|null};
export function PreferenceMetadataBadges({record,onSaved,onDraftChange}:{record:ClinicalRecord;onSaved?:()=>void;onDraftChange?:(busy:boolean)=>void}){
  const [snapshot,setSnapshot]=useState(record);
  const [selection,setSelection]=useState(()=>explicitPreferenceMetadata(record));
  const [unsaved,setUnsaved]=useState<Choice|null>(null),[pending,setPending]=useState(false),[error,setError]=useState("");
  const [conflict,setConflict]=useState(false),[latest,setLatest]=useState<ClinicalRecord|null>(null),[loading,setLoading]=useState(false);
  useDraftGuard(unsaved!==null);
  // Keep the same card/control identity through successful saves; adopt only a
  // fresh, non-stale server snapshot when no local choice awaits resolution.
  if(!pending&&!unsaved&&!conflict&&record!==snapshot&&(record.revision??0)>=(snapshot.revision??0)){
    setSnapshot(record);setSelection(explicitPreferenceMetadata(record));
  }
  async function persist(choice:Choice,revision:number){
    setPending(true);setError("");setUnsaved(choice);onDraftChange?.(true);
    try{
      const result=await api<ClinicalRecord>(`health-records/${encodeURIComponent(record.id)}`,{method:"PATCH",body:JSON.stringify({operation:"preference-metadata",expectedRevision:revision,[choice.field]:choice.value})});
      setSnapshot(result);setSelection(explicitPreferenceMetadata(result));setUnsaved(null);setConflict(false);setLatest(null);toast.success("Preferansevalget er lagret.");onDraftChange?.(false);onSaved?.();
    }catch(reason){
      if(reason instanceof RequestError&&reason.status===409){setConflict(true);setLatest(null);setError("Preferansen er endret i en annen økt. Valget ditt er beholdt. Sammenlign nyeste verdier før du prøver igjen.");}
      else setError(reason instanceof Error?reason.message:"Valget ble ikke lagret. Valget ditt er beholdt.");
    }finally{setPending(false);}
  }
  function choose(choice:Choice){if(pending||conflict||unsaved||!snapshot.revision)return;setSelection(previous=>({...previous,[choice.field]:choice.value}));void persist(choice,snapshot.revision);}
  async function fetchLatest(){setLoading(true);try{const detail=await api<HealthRecordDetail>(`health-records/${encodeURIComponent(record.id)}`);setLatest(detail.record);}catch(reason){setError(reason instanceof Error?reason.message:"Nyeste preferanseverdier kunne ikke hentes.");}finally{setLoading(false);}}
  const newest=latest?explicitPreferenceMetadata(latest):null;
  return <div className={styles.metadata}>
    <HealthMetadataOptions label="Holdning" options={stanceOptions} value={selection.preferenceStance??"unknown"} disabled={pending||conflict||unsaved!==null||!snapshot.revision} onChange={value=>choose({field:"preferenceStance",value:value==="unknown"?null:value as HealthPreferenceStance})}/>
    <HealthMetadataOptions label="Prioritet" options={priorityOptions} value={selection.preferencePriority??"unknown"} disabled={pending||conflict||unsaved!==null||!snapshot.revision} onChange={value=>choose({field:"preferencePriority",value:value==="unknown"?null:value as HealthPreferencePriority})}/>
    {pending&&<p role="status" className="sr-only">Lagrer preferansevalget …</p>}
    {error&&<p role="alert" className={styles.status}>{error}</p>}
    {conflict&&<div className={styles.comparison}><Button type="button" variant="outline" disabled={loading||pending} onClick={()=>{void fetchLatest();}}>Hent nyeste preferanseverdier</Button>{latest&&newest&&<><p className="font-medium">Nyeste lagrede verdier</p><p className="subtle">Holdning: {stanceOptions.find(option=>option.value===newest.preferenceStance)?.label??"Uavklart"}. Prioritet: {priorityOptions.find(option=>option.value===newest.preferencePriority)?.label??"Uavklart"}.</p><p className="subtle">Ditt valg vises fortsatt over. Bare dette valget lagres på nyeste revisjon; andre opplysninger beholdes.</p><Button type="button" variant="outline" disabled={pending} onClick={()=>{if(unsaved&&latest.revision)void persist(unsaved,latest.revision);}}>Lagre mitt valg etter sammenligning</Button></>}</div>}
    {unsaved&&!pending&&!conflict&&<Button type="button" variant="outline" onClick={()=>{void persist(unsaved,snapshot.revision!);}}>Prøv å lagre valget igjen</Button>}
    {unsaved&&!pending&&<Button type="button" variant="ghost" onClick={()=>{const restored=latest??snapshot;setSnapshot(restored);setSelection(explicitPreferenceMetadata(restored));setUnsaved(null);setError("");setConflict(false);setLatest(null);onDraftChange?.(false);}}>Forkast ulagret valg</Button>}
  </div>;
}
