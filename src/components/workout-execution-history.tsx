"use client";
import {useRef,useState} from 'react';
import Link from 'next/link';
import type {WorkoutDetail,WorkoutTemplate} from '@/domain/workouts';
import type {WorkoutExecution} from '@/domain/workout-executions';
import {api} from '@/lib/api-client';
import {useWorkoutRequest} from '@/hooks/use-workout-request';
import {formatDate,useResource} from '@/hooks/use-resource';
import {ErrorState,Loading} from './common';
import {Button} from './ui/button';
import {Badge} from './ui/badge';
import {WorkoutExecutionEditor} from './workout-execution-editor';
import {WorkoutPrescriptionSummary} from './workout-prescription';
import {displayExerciseOrder} from './workout-exercises-presentation';

export function WorkoutExecutionFacts({template,execution}:{template:WorkoutTemplate;execution:WorkoutExecution}){
 return <div className="grid min-w-0 gap-3">{displayExerciseOrder(template.exercises.length,template.exerciseOrder).map((index,position)=>{const value=execution.exercises.find(item=>item.exerciseIndex===index);return <div key={index} className="grid min-w-0 gap-2"><p className="break-words text-sm font-medium">Øvelse {position+1}: {template.exercises[index].name}</p>{value&&<WorkoutPrescriptionSummary value={value}/>}<p className="subtle">{!value||Object.keys(value).length===1?'Ingen verdier registrert.':null}</p></div>;})}</div>;
}
function ExecutionValues({execution}:{execution:WorkoutExecution}){
 const [open,setOpen]=useState(false);
 const detail=useResource<WorkoutDetail>(open?`workout-templates/${execution.templateId}?version=${execution.versionId}`:null);
 return <details onToggle={event=>setOpen(event.currentTarget.open)}><summary className="cursor-pointer text-sm font-medium">Registrerte verdier</summary><div className="mt-3 grid min-w-0 gap-3">{detail.loading&&<Loading/>}{detail.error&&<ErrorState message={detail.error} retry={detail.reload}/>}{detail.data&&<WorkoutExecutionFacts template={detail.data.template} execution={execution}/>}</div></details>;
}

export function WorkoutExecutionHistory({executions,onSaved}:{executions:WorkoutExecution[];onSaved:()=>void}){
 const [editing,setEditing]=useState<{execution:WorkoutExecution;detail:WorkoutDetail}|null>(null),[pending,setPending]=useState<string|null>(null),[error,setError]=useState('');
 const busy=useRef(false),send=useWorkoutRequest();
 async function edit(execution:WorkoutExecution){if(busy.current)return;busy.current=true;setPending(execution.id);setError('');try{const detail=await api<WorkoutDetail>(`workout-templates/${execution.templateId}?version=${execution.versionId}`);setEditing({execution,detail});}catch(failure){setError(failure instanceof Error?failure.message:'Gjennomføringen kunne ikke åpnes.');}finally{busy.current=false;setPending(null);}}
 async function remove(execution:WorkoutExecution){if(busy.current||!window.confirm('Slette denne gjennomføringen? De manuelt registrerte verdiene fjernes. Garmin-aktiviteten beholdes.'))return;busy.current=true;setPending(execution.id);setError('');try{await send(`workout-executions/${execution.id}`,'DELETE',{expectedRevision:execution.revision});onSaved();}catch(failure){setError(failure instanceof Error?failure.message:'Gjennomføringen ble ikke slettet.');}finally{busy.current=false;setPending(null);}}
 return <>{error&&<ErrorState message={error}/>}<div className="grid min-w-0 gap-4">{executions.map(execution=><article aria-label={`Gjennomføring ${formatDate(execution.localDate)}`} key={execution.id} className="grid min-w-0 gap-3 rounded-lg border p-4"><div className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="font-medium">{formatDate(execution.localDate)}</h3><Badge variant="outline">Versjon {execution.versionNumber}</Badge>{execution.activityId&&<Badge variant="secondary">Koblet til Garmin</Badge>}</div><p className="subtle">{new Intl.DateTimeFormat('nb-NO',{timeZone:execution.timeZone,hour:'2-digit',minute:'2-digit'}).format(new Date(execution.observedAt))} · {execution.timeZone}</p>
  <ExecutionValues execution={execution}/>{execution.notes&&<p className="break-words whitespace-pre-wrap text-sm">{execution.notes}</p>}
  <div className="flex flex-wrap gap-2"><Button asChild variant="link" className="h-auto px-0"><Link href={`/training/workouts/${execution.templateId}?version=${execution.versionId}`}>Se opplegg · versjon {execution.versionNumber}</Link></Button><Button variant="outline" disabled={pending!==null} onClick={()=>void edit(execution)}>Rediger gjennomføring</Button><Button variant="ghost" disabled={pending!==null} onClick={()=>void remove(execution)}>{pending===execution.id?'Venter …':'Slett gjennomføring'}</Button></div>
 </article>)}</div>{editing&&<WorkoutExecutionEditor template={editing.detail.template} execution={editing.execution} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);onSaved();}}/>}</>;
}
