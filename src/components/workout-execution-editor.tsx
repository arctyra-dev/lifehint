"use client";

import {useEffect,useId,useRef,useState,type FormEvent} from 'react';
import type {WorkoutTemplate,WorkoutActivity} from '@/domain/workouts';
import {workoutExecutionInputSchema,type WorkoutExecution,type WorkoutExecutionInput} from '@/domain/workout-executions';
import {useDraftGuard} from './navigation-guard';
import {useResource} from '@/hooks/use-resource';
import {useWorkoutRequest} from '@/hooks/use-workout-request';
import {getStayTimeOptions,resolveStayTime} from '@/lib/stay-time';
import {api} from '@/lib/api-client';
import {useSession} from './providers';
import {ErrorState,Loading} from './common';
import {Button} from './ui/button';
import {Input} from './ui/input';
import {Textarea} from './ui/textarea';
import {Checkbox} from './ui/checkbox';
import {Field,FieldGroup,FieldLabel,FieldDescription} from './ui/field';
import {Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription,DialogFooter} from './ui/dialog';
import {Select,SelectContent,SelectGroup,SelectItem,SelectTrigger,SelectValue} from './ui/select';
import {WorkoutPrescriptionSummary} from './workout-prescription';
import {WorkoutFormatSummary} from './workout-format-fields';
import {displayExerciseOrder} from './workout-exercises-presentation';

type Actual=WorkoutExecutionInput['exercises'][number];
function wallTime(instant:string,timeZone:string){
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(instant));
 const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(item=>item.type===type)!.value;
 return `${part('year')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** Planned quantities are reference only; empty actual values stay unknown. */
export function WorkoutExecutionFields({template,values,onChange,disabled=false}:{template:WorkoutTemplate;values:Actual[];onChange:(values:Actual[])=>void;disabled?:boolean}){
 const id=useId(),repetitionsBeforeFailure=useRef<Record<number,number|undefined>>({}),dropsetBeforeRemoval=useRef<Record<number,Actual['dropset']>>({});
 function change(index:number,patch:Partial<Actual>){const value={...(values.find(item=>item.exerciseIndex===index)??{exerciseIndex:index}),...patch};onChange([...values.filter(item=>item.exerciseIndex!==index),value]);}
 return <FieldGroup>{displayExerciseOrder(template.exercises.length,template.exerciseOrder).map((index,position)=>{
  const exercise=template.exercises[index],value=values.find(item=>item.exerciseIndex===index)??{exerciseIndex:index},prefix=`Øvelse ${position+1}`;
  const fields=[['weightKg','Utført vekt (kg)',1000],['sets','Utførte sett',30],['repetitions','Utførte repetisjoner',200],['durationSeconds','Utført varighet (sekunder)',14400]] as const;
  const hasPlan=['weightKg','sets','repetitions','repetitionMode','durationSeconds'].some(key=>key in exercise);
  const prominent=(key:typeof fields[number][0])=>(template.format?.type==='intervals'&&key==='durationSeconds')||(hasPlan?(key in exercise||(key==='repetitions'&&exercise.repetitionMode!==undefined)):(template.format?.type==='intervals'?false:key==='weightKg'||key==='repetitions'||(key==='sets'&&(!template.format||template.format.type==='standard'))));
  const hasAdditional=fields.some(([key])=>!prominent(key)&&value[key]!==undefined)||value.repetitionMode!==undefined||value.dropset!==undefined;
  const renderFields=(additional:boolean)=><FieldGroup>{fields.filter(([key])=>prominent(key)!==additional&&(key!=='repetitions'||value.repetitionMode!=='to_failure')).map(([key,label,max])=><Field key={key}><FieldLabel htmlFor={`${id}-${index}-${key}`}>{label}</FieldLabel><Input id={`${id}-${index}-${key}`} type="number" min={0} max={max} step={key==='weightKg'?'any':1} inputMode={key==='weightKg'?'decimal':'numeric'} aria-label={`${prefix}: ${label}`} value={value[key]??''} onChange={event=>change(index,{[key]:event.target.value===''?undefined:Number(event.target.value)})}/></Field>)}</FieldGroup>;
  return <fieldset key={index} disabled={disabled} aria-label={`${prefix}: ${exercise.name}`} className="grid min-w-0 gap-4 rounded-lg border p-4"><legend className="px-1 font-medium">{prefix}: {exercise.name}</legend>
   <div className="grid min-w-0 gap-2"><p className="text-sm font-medium">Planlagt opplegg</p><WorkoutPrescriptionSummary value={exercise}/>{!['weightKg','sets','repetitions','repetitionMode','durationSeconds','dropset'].some(key=>key in exercise)&&<p className="subtle">Ingen planlagte tall.</p>}</div>
   <FieldDescription>Registrer det du utførte. Tomme felt betyr ukjent.</FieldDescription>
   {renderFields(false)}
   <details className="min-w-0 rounded-md border p-3"><summary className="cursor-pointer font-medium">Flere verdier <span className="sr-only">for {prefix}: {exercise.name}</span>{hasAdditional&&<span className="text-sm font-normal text-muted-foreground"> · Inneholder registrerte verdier</span>}</summary><div className="grid gap-4 pt-4">{renderFields(true)}
   <Field orientation="horizontal"><Checkbox id={`${id}-${index}-failure`} checked={value.repetitionMode==='to_failure'} onCheckedChange={checked=>{if(checked===true){repetitionsBeforeFailure.current[index]=value.repetitions;change(index,{repetitionMode:'to_failure',repetitions:undefined});}else{change(index,{repetitionMode:undefined,repetitions:repetitionsBeforeFailure.current[index]});delete repetitionsBeforeFailure.current[index];}}}/><FieldLabel htmlFor={`${id}-${index}-failure`}>{prefix}: Utført til utmattelse</FieldLabel></Field>
   <Field orientation="horizontal"><Checkbox id={`${id}-${index}-dropset`} checked={value.dropset!==undefined} onCheckedChange={checked=>{if(checked===true){change(index,{dropset:dropsetBeforeRemoval.current[index]??{steps:[{}]}});delete dropsetBeforeRemoval.current[index];}else{dropsetBeforeRemoval.current[index]=value.dropset;change(index,{dropset:undefined});}}}/><FieldLabel htmlFor={`${id}-${index}-dropset`}>{prefix}: Utført dropsett</FieldLabel></Field>
   {value.dropset&&<FieldGroup>{value.dropset.steps.map((step,stepIndex)=><fieldset className="grid min-w-0 gap-3 rounded-md border p-3" key={stepIndex}><legend>Trinn {stepIndex+1}</legend>{([['weightKg','Vekt (kg)',1000],['repetitions','Repetisjoner',200]] as const).map(([key,label,max])=><Field key={key}><FieldLabel htmlFor={`${id}-${index}-${stepIndex}-${key}`}>{label}</FieldLabel><Input id={`${id}-${index}-${stepIndex}-${key}`} aria-label={`${prefix}, trinn ${stepIndex+1}: ${label}`} type="number" min={0} max={max} step={key==='weightKg'?'any':1} value={step[key]??''} onChange={event=>change(index,{dropset:{steps:value.dropset!.steps.map((item,i)=>i===stepIndex?{...item,[key]:event.target.value===''?undefined:Number(event.target.value)}:item)}})}/></Field>)}{value.dropset!.steps.length>1&&<Button type="button" variant="ghost" onClick={()=>change(index,{dropset:{steps:value.dropset!.steps.filter((_,i)=>i!==stepIndex)}})}>Fjern trinn {stepIndex+1}</Button>}</fieldset>)}<Button type="button" variant="outline" disabled={value.dropset.steps.length>=10} onClick={()=>change(index,{dropset:{steps:[...value.dropset!.steps,{}]}})}>Legg til utført trinn</Button></FieldGroup>}
   </div></details>
  </fieldset>;
 })}</FieldGroup>;
}

export function WorkoutExecutionEditor({template,execution,onClose,onSaved}:{template:WorkoutTemplate;execution?:WorkoutExecution;onClose:()=>void;onSaved:()=>void}){
 const {session}=useSession(),id=useId();
 const [timeZone,setTimeZone]=useState(execution?.timeZone??session?.profile?.timeZone??Intl.DateTimeFormat().resolvedOptions().timeZone);
 const [editingZone,setEditingZone]=useState(false);
 const [valuesGeneration,setValuesGeneration]=useState(0);
 const [observed,setObserved]=useState(()=>wallTime(execution?.observedAt??new Date().toISOString(),timeZone));
 const originalOccurrence=execution?`${new Date(execution.observedAt).toISOString().slice(0,16)}:00.000Z`:'';
 const [occurrence,setOccurrence]=useState(originalOccurrence);
 const [notes,setNotes]=useState(execution?.notes??''),[values,setValues]=useState<Actual[]>(execution?.exercises??[]),[activityId,setActivityId]=useState<string|null>(execution?.activityId??null);
 const [changed,setChanged]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('');
 const [previous,setPrevious]=useState<{value?:WorkoutExecution;loading:boolean;error?:string}>({loading:!execution}),[previousAttempt,setPreviousAttempt]=useState(0);
 const busy=useRef(false),send=useWorkoutRequest();
 const options=getStayTimeOptions(observed,timeZone);
 const activityResource=useResource<{activities:WorkoutActivity[]}>(`workout-execution-activities?date=${encodeURIComponent(observed.slice(0,10))}`);
 const activities=activityResource.data?.activities??[];
 useEffect(()=>{
  if(execution)return;
  const controller=new AbortController();
  async function load(){
   try{const page=await api<{executions:WorkoutExecution[];nextCursor:string|null}>(`workout-templates/${template.id}/executions?version=${encodeURIComponent(template.versionId)}&limit=1`,{signal:controller.signal});
    if(!controller.signal.aborted)setPrevious({value:page.executions.find(item=>item.versionId===template.versionId),loading:false});
   }catch(failure){if(!controller.signal.aborted)setPrevious({loading:false,error:failure instanceof Error?failure.message:'Tidligere verdier kunne ikke hentes.'});}
  }
  void load();return()=>controller.abort();
 },[execution,template.id,template.versionId,previousAttempt]);
 useDraftGuard(changed||pending);
 function close(){if(!pending&&(!changed||window.confirm('Forkaste den ulagrede gjennomføringen?')))onClose();}
 async function save(event:FormEvent){
  event.preventDefault();if(busy.current)return;
  setError('');
  let payload:WorkoutExecutionInput;
  try{const observedAt=execution&&observed===wallTime(execution.observedAt,execution.timeZone)&&timeZone===execution.timeZone&&occurrence===originalOccurrence?execution.observedAt:resolveStayTime(observed,timeZone,occurrence);const parsed=workoutExecutionInputSchema.safeParse({versionId:template.versionId,observedAt,timeZone,notes,exercises:values,activityId,requestId:crypto.randomUUID()});if(!parsed.success)throw new Error('Kontroller dato, tidssone og registrerte verdier.');payload=parsed.data;}
  catch(failure){setError(failure instanceof Error?failure.message:'Kontroller opplysningene.');return;}
  busy.current=true;setPending(true);
  try{const {requestId:_,...body}=payload;void _;await send(execution?`workout-executions/${execution.id}`:`workout-templates/${template.id}/executions`,execution?'PATCH':'POST',{...body,...(execution?{expectedRevision:execution.revision}:{})});setChanged(false);onSaved();}
  catch(failure){setError(failure instanceof Error?failure.message:'Gjennomføringen ble ikke lagret. Prøv igjen.');}
  finally{busy.current=false;setPending(false);}
 }
 const prior=previous.value;
 return <Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent><DialogHeader><DialogTitle>{execution?'Rediger gjennomføring':'Registrer gjennomføring'}</DialogTitle><DialogDescription>{template.name} · versjon {template.versionNumber}. Verdiene er dine registreringer; Garmin bekrefter ikke enkeltøvelsene.</DialogDescription></DialogHeader><form onSubmit={save}><FieldGroup><fieldset disabled={pending} className="grid min-w-0 gap-5">
  <FieldGroup><Field><FieldLabel htmlFor={`${id}-date`}>Dato og klokkeslett</FieldLabel><Input id={`${id}-date`} type="datetime-local" required value={observed} onChange={event=>{setObserved(event.target.value);setOccurrence('');setChanged(true);}}/></Field>
  <Field><div className="flex flex-wrap items-center gap-2"><span>Tidssone: {timeZone.split('/').at(-1)?.replaceAll('_',' ')} ({timeZone})</span><Button type="button" variant="outline" onClick={()=>setEditingZone(value=>!value)} aria-expanded={editingZone} aria-controls={`${id}-zone-field`}>{editingZone?'Ferdig':'Endre tidssone'}</Button></div><FieldDescription>Klokkeslettet følger denne tidssonen.</FieldDescription><div id={`${id}-zone-field`} hidden={!editingZone}><FieldLabel htmlFor={`${id}-zone`}>Tidssone</FieldLabel><Input id={`${id}-zone`} value={timeZone} onChange={event=>{setTimeZone(event.target.value);setOccurrence('');setChanged(true);}}/></div></Field>
  {options.length>1&&<Field><FieldLabel>Klokkeslett ved vintertid</FieldLabel><Select value={occurrence} onValueChange={value=>{setOccurrence(value);setChanged(true);}}><SelectTrigger aria-label="Velg første eller andre tidspunkt"><SelectValue placeholder="Velg første eller andre gang"/></SelectTrigger><SelectContent><SelectGroup>{options.map((option,i)=><SelectItem key={option.instant} value={option.instant}>{i===0?'Første gang':'Andre gang'} ({option.offset})</SelectItem>)}</SelectGroup></SelectContent></Select></Field>}
  {prior&&!execution&&<><Button type="button" variant="outline" onClick={()=>{setValues(structuredClone(prior.exercises));setValuesGeneration(generation=>generation+1);setChanged(true);}}>Kopier forrige verdier</Button><FieldDescription>Kopierer bare øvelsesverdier fra forrige gjennomføring av denne versjonen. Dato, merknad og Garmin-kobling beholdes.</FieldDescription></>}
  {previous.loading&&<p className="subtle" role="status">Henter tidligere verdier for denne versjonen …</p>}{previous.error&&<ErrorState message={previous.error} retry={()=>setPreviousAttempt(value=>value+1)}/>}
  <WorkoutFormatSummary value={template.format}/>
  <WorkoutExecutionFields key={valuesGeneration} template={template} values={values} disabled={pending} onChange={next=>{setValues(next);setChanged(true);}}/>
  <Field><FieldLabel htmlFor={`${id}-notes`}>Merknad</FieldLabel><Textarea id={`${id}-notes`} maxLength={4000} value={notes} onChange={event=>{setNotes(event.target.value);setChanged(true);}}/></Field>
  <Field><FieldLabel htmlFor={`${id}-activity`}>Garmin-aktivitet (valgfritt)</FieldLabel><Select value={activityId??'__none'} onValueChange={value=>{setActivityId(value==='__none'?null:value);setChanged(true);}}><SelectTrigger id={`${id}-activity`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="__none">Uten Garmin-aktivitet</SelectItem>{activityId&&!activities.some(activity=>activity.id===activityId)&&<SelectItem value={activityId}>Nåværende Garmin-kobling</SelectItem>}{activities.map(activity=><SelectItem key={activity.id} value={activity.id}>{activity.name} · {new Intl.DateTimeFormat('nb-NO',{timeZone:activity.timeZone,hour:'2-digit',minute:'2-digit'}).format(new Date(activity.startAt))}</SelectItem>)}</SelectGroup></SelectContent></Select><FieldDescription>Viser importerte aktiviteter på valgt dato. Samme trening telles én gang.</FieldDescription>{activityResource.loading&&<Loading/>}{activityResource.error&&<ErrorState message={activityResource.error} retry={activityResource.reload}/>}</Field>
  </FieldGroup></fieldset>{error&&<ErrorState message={error}/>}<DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={close}>Avbryt</Button><Button type="submit" disabled={pending}>{pending?'Lagrer …':execution?'Lagre endringer':'Registrer gjennomføring'}</Button></DialogFooter></FieldGroup></form></DialogContent></Dialog>;
}
