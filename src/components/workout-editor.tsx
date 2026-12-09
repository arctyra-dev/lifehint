"use client";

import { useRef, useState, type FormEvent } from 'react';
import { ArrowUp, ArrowDown, Plus, Trash2, ChevronsUpDown } from 'lucide-react';
import type { Exercise } from '@/domain/exercises';
import type {WorkoutProgram,WorkoutFormat,WorkoutTemplate} from '@/domain/workouts';
import {workoutExercisesForFormat} from '@/domain/workout-draft';
import { useDraftGuard } from '@/components/navigation-guard';
import { useWorkoutRequest } from '@/hooks/use-workout-request';
import { workoutCreateSchema } from '@/domain/workouts';
import {workoutVersionCreateSchema} from '@/domain/workout-versioning';
import { ErrorState } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ExercisePicker } from './exercise-picker';
import {WorkoutPrescriptionFields,type WorkoutPrescriptionValue} from './workout-prescription';
import {Select,SelectContent,SelectItem,SelectTrigger,SelectValue} from './ui/select';
import {WorkoutProgramEditor} from './workout-program-editor';
import {WorkoutFormatFields} from './workout-format-fields';
import {displayExerciseOrder} from './workout-exercises-presentation';

interface DraftExercise {key: string; exerciseId?: string; name: string; description: string; guidanceUrl: string; prescription:WorkoutPrescriptionValue}

export function WorkoutEditor({ onClose, onSaved,programs=[],initialProgramId=null,onProgramCreated,template }: {onClose: () => void; onSaved: (programId: string | null) => void;programs?:WorkoutProgram[];initialProgramId?:string|null;onProgramCreated?:()=>void;template?:WorkoutTemplate}) {
  const initialExercises=()=>template?displayExerciseOrder(template.exercises.length,template.exerciseOrder).map(index=>{const {exerciseId,name,description,guidanceUrl,...prescription}=template.exercises[index];return {key:`initial-${index}`,exerciseId,name,description,guidanceUrl:guidanceUrl??'',prescription};}):[];
  const [name, setName] = useState(template?.name??''), [exercises, setExercises] = useState<DraftExercise[]>(initialExercises);
  const [programId,setProgramId]=useState<string|null>(template?.programId??initialProgramId);
  const [createdPrograms,setCreatedPrograms]=useState<WorkoutProgram[]>([]),[creatingProgram,setCreatingProgram]=useState(false),[programSelectOpen,setProgramSelectOpen]=useState(false);
  const programTrigger=useRef<HTMLButtonElement>(null),addingProgram=useRef(false);
  const availablePrograms=[...new Map([...programs,...createdPrograms].map(program=>[program.id,program])).values()];
  const [format,setFormat]=useState<WorkoutFormat|undefined>(template?.format);
  const formatDrafts=useRef<Partial<Record<WorkoutFormat['type'],WorkoutFormat>>>({});
  const [picking, setPicking] = useState<{replaceKey?: string} | null>(null);
  const exerciseCards = useRef(new Map<string, HTMLFieldSetElement>());
  const selectedExerciseKey = useRef<string | null>(null);
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const busy = useRef(false), send = useWorkoutRequest();
  const dirty = template?name!==template.name||JSON.stringify(exercises)!==JSON.stringify(initialExercises())||JSON.stringify(format)!==JSON.stringify(template.format):!!name||exercises.length>0||programId!==initialProgramId||format!==undefined;
  useDraftGuard(dirty || pending);
  function changeFormat(next:WorkoutFormat){
    const currentType=format?.type??'standard';
    formatDrafts.current[currentType]=format??{type:'standard'};
    setFormat(next.type===currentType?next:formatDrafts.current[next.type]??next);
  }
  function closeProgram(){setCreatingProgram(false);requestAnimationFrame(()=>programTrigger.current?.focus());}

  function select(exercise: Exercise) {
    const key = picking?.replaceKey ?? crypto.randomUUID();
    selectedExerciseKey.current = key;
    setExercises(items => picking?.replaceKey ? items.map(item => item.key === key ? {...item, exerciseId: exercise.id, name: exercise.name} : item) : [...items, {key, exerciseId: exercise.id, name: exercise.name, description: '',guidanceUrl:'',prescription:{}}]);
    setPicking(null);
  }
  function move(index: number, offset: number) {
    setExercises(items => {const next = [...items]; [next[index], next[index + offset]] = [next[index + offset], next[index]]; return next;});
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy.current) return;
    const content={name,format,exercises:workoutExercisesForFormat(exercises.map(({exerciseId,name,description,guidanceUrl,prescription})=>({...prescription,...(exerciseId?{exerciseId}:{}),name,description,...(guidanceUrl.trim()?{guidanceUrl:guidanceUrl.trim()}:{})})),format),requestId:crypto.randomUUID()};
    const parsed = template?workoutVersionCreateSchema.safeParse({...content,expectedRevision:template.revision}):workoutCreateSchema.safeParse({...content,programId});
    if (!parsed.success) {setError('Kontroller navn, øvelser og de valgte verdiene før du lagrer. Du kan legge til opptil 80 øvelser.'); return;}
    busy.current = true; setPending(true); setError('');
    try {await send(template?`workout-templates/${template.id}/versions`:'workout-templates', 'POST', {name:parsed.data.name,...(template?{expectedRevision:template.revision}:{programId}),format:parsed.data.format,exercises:parsed.data.exercises}); onSaved(programId);}
    catch (failure) {setError(failure instanceof Error ? failure.message : 'Treningsøkten ble ikke lagret. Prøv igjen.');}
    finally {busy.current = false; setPending(false);}
  }

  function close(){if(!pending&&(!dirty||window.confirm('Forkaste den ulagrede treningsøkten?')))onClose();}
  return <><Dialog open onOpenChange={open=>{if(!open)close();}}><DialogContent><DialogHeader><DialogTitle>{template?'Ny versjon':'Ny treningsøkt'}</DialogTitle><DialogDescription>{template?`Bygger på versjon ${template.versionNumber}. Tidligere versjoner og gjennomføringer beholdes.`:'Velg øvelser og legg til eget opplegg. Senere endringer lagres som en ny versjon.'}</DialogDescription></DialogHeader><form onSubmit={save} className="grid min-w-0 gap-5"><fieldset disabled={pending} className="grid min-w-0 gap-5">
    <Field><FieldLabel htmlFor="workout-name">Navn på treningsøkten</FieldLabel><Input id="workout-name" maxLength={160} required value={name} onChange={event => setName(event.target.value)}/></Field>
    {!template&&<Field><FieldLabel htmlFor="workout-program">Treningsoppsett</FieldLabel><Select open={programSelectOpen} onOpenChange={setProgramSelectOpen} value={programId??'__none'} onValueChange={value=>{setProgramSelectOpen(false);if(value==='__new'){addingProgram.current=true;return;}setProgramId(value==='__none'?null:value);}}><SelectTrigger ref={programTrigger} id="workout-program" className="w-full"><SelectValue/></SelectTrigger><SelectContent onCloseAutoFocus={event=>{if(addingProgram.current){event.preventDefault();addingProgram.current=false;setCreatingProgram(true);}}}><SelectItem value="__none">Uten oppsett</SelectItem>{availablePrograms.map(program=><SelectItem key={program.id} value={program.id}>{program.name}</SelectItem>)}<SelectItem value="__new"><Plus aria-hidden="true"/>Nytt oppsett</SelectItem></SelectContent></Select></Field>}
    <WorkoutFormatFields value={format} onChange={changeFormat} disabled={pending}/>
    <div className="grid gap-5">{exercises.map((exercise, index) => <fieldset key={exercise.key} ref={node=>{if(node)exerciseCards.current.set(exercise.key,node);else exerciseCards.current.delete(exercise.key);}} tabIndex={-1} aria-label={`Øvelse ${index + 1}: ${exercise.name}`} className="grid min-w-0 scroll-mt-4 gap-4 rounded-lg border p-4 focus-visible:outline-2 focus-visible:outline-ring"><legend className="px-1 text-sm font-medium">Øvelse {index + 1}</legend><Field><FieldLabel htmlFor={`workout-exercise-${exercise.key}`}>Valgt øvelse</FieldLabel><Button id={`workout-exercise-${exercise.key}`} type="button" variant="outline" className="h-auto min-h-10 w-full justify-between whitespace-normal text-left" aria-label={`Bytt øvelse ${index + 1}`} onClick={() => setPicking({replaceKey: exercise.key})}><span className="min-w-0 break-words">{exercise.name}</span><ChevronsUpDown aria-hidden="true"/></Button></Field>
      <WorkoutPrescriptionFields value={exercise.prescription} labelPrefix={`Øvelse ${index+1}`} disabled={pending} hideSets={!!format&&format.type!=='standard'} hideDuration={format?.type==='intervals'} onAmrap={()=>changeFormat({type:'amrap'})} onChange={prescription=>setExercises(items=>items.map(item=>item.key===exercise.key?{...item,prescription}:item))}/>
      <Field><FieldLabel htmlFor={`workout-description-${exercise.key}`}>Beskrivelse for øvelse {index + 1}</FieldLabel><Textarea id={`workout-description-${exercise.key}`} maxLength={2000} value={exercise.description} onChange={event => setExercises(items => items.map(item => item.key === exercise.key ? {...item, description: event.target.value} : item))}/><FieldDescription>Valgfri beskrivelse for denne økten. Deles ikke i øvelsesregisteret.</FieldDescription></Field>
      <Field><FieldLabel htmlFor={`workout-guidance-${exercise.key}`}>Veiledningslenke for øvelse {index + 1}</FieldLabel><Input id={`workout-guidance-${exercise.key}`} type="url" maxLength={2048} placeholder="https://…" value={exercise.guidanceUrl} onChange={event=>setExercises(items=>items.map(item=>item.key===exercise.key?{...item,guidanceUrl:event.target.value}:item))}/><FieldDescription>Valgfri lenke til utførelsen, for eksempel på YouTube eller Instagram. Privat for denne treningsøkten.</FieldDescription></Field>
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="icon" aria-label={`Flytt øvelse ${index + 1} opp`} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp/></Button><Button type="button" variant="outline" size="icon" aria-label={`Flytt øvelse ${index + 1} ned`} disabled={index === exercises.length - 1} onClick={() => move(index, 1)}><ArrowDown/></Button><Button type="button" variant="ghost" size="icon" aria-label={`Fjern øvelse ${index + 1}`} onClick={() => setExercises(items => items.filter(item => item.key !== exercise.key))}><Trash2/></Button></div>
    </fieldset>)}</div><Button type="button" variant="outline" disabled={exercises.length >= 80} onClick={() => setPicking({})}><Plus aria-hidden="true"/>Legg til øvelse</Button>
    </fieldset>{error && <ErrorState message={error}/>}<DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={onClose}>Avbryt</Button><Button type="submit" disabled={pending}>{pending?'Lagrer …':template?'Lagre ny versjon':'Lagre treningsøkt'}</Button></DialogFooter></form></DialogContent></Dialog>{picking && <ExercisePicker onSelect={select} onClose={() => setPicking(null)} onCloseAutoFocus={event=>{
      const key=selectedExerciseKey.current;
      if(!key)return;
      event.preventDefault();selectedExerciseKey.current=null;
      requestAnimationFrame(()=>{const card=exerciseCards.current.get(key);card?.focus({preventScroll:true});card?.scrollIntoView({block:'start',behavior:'instant'});});
    }}/>} {creatingProgram&&<WorkoutProgramEditor onClose={closeProgram} onSaved={saved=>{setCreatedPrograms(items=>[...items,saved]);setProgramId(saved.id);closeProgram();onProgramCreated?.();}}/>}</>;
}
