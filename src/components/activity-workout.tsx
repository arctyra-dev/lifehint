"use client";
import Link from "next/link";
import { useState } from "react";
import type { Activity,ActivityWorkout,WorkoutTemplateSummary,WorkoutDetail } from "@/contracts";
import { useResource } from "@/hooks/use-resource";
import { useWorkoutRequest } from "@/hooks/use-workout-request";
import { api,RequestError } from "@/lib/api-client";
import { ErrorState,Loading } from "@/components/common";
import { WorkoutExercises } from "./workout-detail";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field,FieldLabel } from "@/components/ui/field";
import { Dialog,DialogContent,DialogDescription,DialogFooter,DialogHeader,DialogTitle } from "@/components/ui/dialog";
import { Select,SelectContent,SelectGroup,SelectItem,SelectTrigger,SelectValue } from "@/components/ui/select";

export function ActivityWorkoutControl({activity}:{activity:Activity}) {
  const [override,setOverride]=useState<ActivityWorkout|null>(null),[picking,setPicking]=useState(false);
  const [pending,setPending]=useState(false),[error,setError]=useState('');
  const source=activity.workout??{templateId:null,templateName:null,archived:false,revision:0,knownAt:null};
  const current=override&&override.revision>source.revision?override:source;
  const send=useWorkoutRequest();
  async function save(templateId:string|null,versionId?:string){
    setPending(true);setError('');
    try{const result=await send<ActivityWorkout>(`activities/${activity.id}/workout`,'PUT',{templateId,...(versionId?{versionId}:{}),expectedRevision:current.revision});setOverride(result);setPicking(false);}
    catch(e){if(e instanceof RequestError&&e.status===409){try{setOverride(await api<ActivityWorkout>(`activities/${activity.id}/workout`));}catch{/* Keep the explicit conflict visible if refresh fails. */}}setError(e instanceof Error?e.message:'Koblingen ble ikke lagret. Prøv igjen.');}
    finally{setPending(false);}
  }
  return <div className="mt-3 grid gap-2">{current.templateId&&<div className="flex min-w-0 flex-wrap items-center gap-2"><Button variant="link" size="sm" className="h-auto max-w-full justify-start whitespace-normal px-0 text-left break-words" asChild><Link href={`/training/workouts/${current.templateId}${current.versionId?`?version=${current.versionId}`:''}`}>{current.templateName}</Link></Button>{current.versionNumber&&<Badge variant="outline">Versjon {current.versionNumber}</Badge>}{current.versionOrigin==='migration_snapshot'&&<span className="subtle">Versjonskobling etablert ved migrering</span>}{current.archived&&<Badge variant="outline">Arkivert</Badge>}</div>}<div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={pending} onClick={()=>{setError('');setPicking(true);}}>{current.templateId?'Bytt treningsøkt':'Koble til treningsøkt'}</Button>{current.templateId&&<Button variant="ghost" size="sm" disabled={pending} onClick={()=>save(null)}>{pending?'Lagrer …':'Fjern kobling'}</Button>}</div>{error&&!picking&&<ErrorState message={error}/>} {picking&&<WorkoutPicker currentId={current.templateId} currentVersionId={current.versionId} pending={pending} error={error} onSave={save} onClose={()=>setPicking(false)}/>}</div>;
}
function WorkoutPicker({currentId,currentVersionId,pending,error,onSave,onClose}:{currentId:string|null;currentVersionId?:string;pending:boolean;error:string;onSave:(id:string,versionId:string)=>void;onClose:()=>void}) {
  const [selected,setSelected]=useState<string|null>(null);
  const list=useResource<{templates:WorkoutTemplateSummary[]}>('workout-templates');
  const detail=useResource<WorkoutDetail>(selected?`workout-templates/${selected}`:null);
  const active=list.data?.templates.filter(t=>!t.archived&&!t.programArchived)??[];
  return <Dialog open onOpenChange={open=>{if(!open&&!pending)onClose();}}><DialogContent><DialogHeader><DialogTitle>Velg treningsøkt</DialogTitle><DialogDescription>Koble aktiviteten til gjeldende versjon av et øvelsesopplegg. Du velger opplegget selv; Garmin bekrefter ikke enkeltøvelsene.</DialogDescription></DialogHeader>{list.loading&&<Loading/>}{list.error&&<ErrorState message={list.error} retry={list.reload}/>}{list.data&&<>{active.length?<Field><FieldLabel htmlFor="activity-workout">Treningsøkt</FieldLabel><Select value={selected??''} onValueChange={setSelected} disabled={pending}><SelectTrigger id="activity-workout"><SelectValue placeholder="Velg et opplegg"/></SelectTrigger><SelectContent><SelectGroup>{active.map(t=><SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectGroup></SelectContent></Select></Field>:<p className="prose-note">Ingen aktive treningsøkter. <Link href="/training" className="underline">Opprett en treningsøkt</Link> før du kobler til aktiviteten.</p>}{detail.loading&&<Loading/>}{detail.error&&<ErrorState message={detail.error} retry={detail.reload}/>} {detail.data&&<WorkoutExercises exercises={detail.data.template.exercises} format={detail.data.template.format} exerciseOrder={detail.data.template.exerciseOrder}/>}</>}{error&&<ErrorState message={error}/>}<DialogFooter><Button variant="outline" disabled={pending} onClick={onClose}>Avbryt</Button><Button disabled={pending||!selected||(selected===currentId&&detail.data?.template.versionId===currentVersionId)||!detail.data||!!detail.error} onClick={()=>{if(selected&&detail.data)onSave(selected,detail.data.template.versionId);}}>{pending?'Lagrer …':'Bekreft kobling'}</Button></DialogFooter></DialogContent></Dialog>;
}
