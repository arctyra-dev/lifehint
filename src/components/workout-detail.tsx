"use client";
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useEffect,useRef,useState} from 'react';
import {toast} from 'sonner';
import {Activity,Archive,ArchiveRestore,ChevronDown,ClipboardList,History} from 'lucide-react';
import type {WorkoutDetail,WorkoutTemplate} from '@/contracts';
import type {WorkoutVersion} from '@/domain/workout-versioning';
import type {WorkoutExecution} from '@/domain/workout-executions';
import {useResource,formatDate} from '@/hooks/use-resource';
import {useWorkoutRequest} from '@/hooks/use-workout-request';
import {api,RequestError} from '@/lib/api-client';
import {ErrorState,Loading,duration,PageHeading} from './common';
import {Button} from './ui/button';
import {DropdownMenu,DropdownMenuTrigger,DropdownMenuContent,DropdownMenuRadioGroup,DropdownMenuRadioItem,DropdownMenuItem,DropdownMenuSeparator} from './ui/dropdown-menu';
import {Tooltip,TooltipTrigger,TooltipContent} from './ui/tooltip';
import {TrainingBreadcrumbs} from './training-breadcrumbs';
import {Badge} from './ui/badge';
import {WorkoutExercises} from './workout-exercises';
import {WorkoutEditor} from './workout-editor';
import {WorkoutExecutionEditor} from './workout-execution-editor';
import {WorkoutExecutionHistory} from './workout-execution-history';
import {SectionDisclosure} from './section-disclosure';
export {WorkoutExercises} from './workout-exercises';

export function WorkoutDetailPage({id,version}:{id:string;version?:string}) {
 const router=useRouter(),query=version?`version=${encodeURIComponent(version)}`:'';
 const [cursor,setCursor]=useState<string|null>(null),[versionCursor,setVersionCursor]=useState<string|null>(null),[executionCursor,setExecutionCursor]=useState<string|null>(null);
 const resource=useResource<WorkoutDetail>(`workout-templates/${id}${query?`?${query}`:''}`);
 const nextPage=useResource<WorkoutDetail>(cursor?`workout-templates/${id}?${query?`${query}&`:''}cursor=${encodeURIComponent(cursor)}`:null);
 const versions=useResource<{versions:WorkoutVersion[];nextCursor:string|null}>(`workout-templates/${id}/versions${versionCursor?`?cursor=${encodeURIComponent(versionCursor)}`:''}`);
 const executions=useResource<{executions:WorkoutExecution[];nextCursor:string|null}>(`workout-templates/${id}/executions${executionCursor?`?cursor=${encodeURIComponent(executionCursor)}`:''}`);
 const reloadDetail=resource.reload,reloadNext=nextPage.reload,reloadVersions=versions.reload,reloadExecutions=executions.reload;
 useEffect(()=>{
  const refresh=()=>{reloadDetail();reloadNext();reloadVersions();reloadExecutions();};
  window.addEventListener('lifehint:agent-training-changed',refresh);
  return ()=>window.removeEventListener('lifehint:agent-training-changed',refresh);
 },[reloadDetail,reloadNext,reloadVersions,reloadExecutions]);
 const activities=cursor?nextPage:resource;
 const [override,setOverride]=useState<WorkoutTemplate|null>(null),[editing,setEditing]=useState(false),[using,setUsing]=useState(false);
 const [pendingOrder,setPendingOrder]=useState<number[]|null>(null),[error,setError]=useState('');
 const [archiving,setArchiving]=useState(false),[archiveError,setArchiveError]=useState('');
 const [archiveRetry,setArchiveRetry]=useState<{archived:boolean;expectedRevision:number}|null>(null);
 const archiveBusy=useRef(false);
 const sendArchive=useWorkoutRequest();
 const [retry,setRetry]=useState<{order:number[];revision:number}|null>(null);
 const busy=useRef(false),send=useWorkoutRequest();
 const original=resource.data?.template;
 const template=override&&original&&override.revision>original.revision?override:original;
 const active=template&&!template.archived&&!template.programArchived;
 function reload(){resource.reload();executions.reload();versions.reload();window.dispatchEvent(new Event('lifehint:training-changed'));}
 function currentVersion(){setOverride(null);setVersionCursor(null);if(version)router.push(`/training/workouts/${id}`);reload();}
 async function archive(){
  if(archiveBusy.current||busy.current||!template)return;
  const attempt=archiveRetry??{archived:!template.archived,expectedRevision:template.revision};
  setArchiveRetry(attempt);
  archiveBusy.current=true;setArchiving(true);setArchiveError('');
  try{const saved=await sendArchive<WorkoutTemplate>(`workout-templates/${id}`,'PATCH',attempt);setArchiveRetry(null);setOverride(null);toast.success(saved.archived?'Økten er arkivert':'Økten er åpnet igjen');reload();}
  catch(failure){setArchiveError(failure instanceof Error?failure.message:'Økten ble ikke oppdatert. Prøv igjen.');if(failure instanceof RequestError&&failure.status===409){setArchiveRetry(null);resource.reload();}}
  finally{archiveBusy.current=false;setArchiving(false);}
 }
 async function saveOrder(order:number[],revision=template?.revision) {
  if(busy.current||archiveBusy.current||revision===undefined)return;
  busy.current=true;setPendingOrder(order);setError('');setRetry({order,revision});
  try {const saved=await send<WorkoutTemplate>(`workout-templates/${id}/order`,'PATCH',{exerciseOrder:order,expectedRevision:revision});setOverride(saved);setRetry(null);toast.success('Ny versjon med rekkefølgen er lagret');reload();}
  catch(failure) {if(failure instanceof RequestError&&failure.status===409){setRetry(null);try{setOverride((await api<WorkoutDetail>(`workout-templates/${id}`)).template);}catch{/* Keep conflict visible. */}}setError(failure instanceof Error?failure.message:'Rekkefølgen ble ikke lagret. Prøv igjen.');}
  finally {busy.current=false;setPendingOrder(null);}
 }
 return <>
  {!template&&<TrainingBreadcrumbs current="Treningsøkt"/>}{resource.loading&&<Loading/>}{resource.error&&<ErrorState message={resource.error} retry={resource.reload}/>}
  {template&&<>
   <TrainingBreadcrumbs program={template.programId?{id:template.programId,name:template.programName??'Treningsoppsett'}:undefined} current={template.name}/>
   <PageHeading title={template.name} description="Velg opplegg og registrer hver gjennomføring med egne verdier." action={<div className="flex flex-wrap items-center gap-2"><Button disabled={!active||version==='original'||archiving||pendingOrder!==null} onClick={()=>setUsing(true)}>Registrer gjennomføring</Button><Button variant="outline" disabled={!active||archiving||pendingOrder!==null} onClick={()=>setEditing(true)}>Ny versjon</Button><Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon" className="text-muted-foreground" disabled={archiving||pendingOrder!==null} aria-label={template.archived?'Åpne økt igjen':'Arkiver økt'} onClick={()=>void archive()}>{template.archived?<ArchiveRestore aria-hidden="true"/>:<Archive aria-hidden="true"/>}</Button></TooltipTrigger><TooltipContent>{template.archived?'Åpne økt igjen':'Arkiver økt'}</TooltipContent></Tooltip></div>}/>
   <div className="mb-5 flex flex-wrap items-center gap-2"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-9 rounded-full px-3 text-xs" aria-label="Velg versjon">{version==='original'?'Opprinnelig kildeinnhold':`Versjon ${template.versionNumber}`}<ChevronDown data-icon="inline-end" aria-hidden="true"/></Button></DropdownMenuTrigger><DropdownMenuContent align="start" className="max-w-[calc(100vw-2rem)]"><DropdownMenuRadioGroup value={version??'__current'} onValueChange={value=>router.push(`/training/workouts/${id}${value==='__current'?'':`?version=${value}`}`)}><DropdownMenuRadioItem value="__current">Gjeldende versjon</DropdownMenuRadioItem>{version&&version!=='original'&&!versions.data?.versions.some(item=>item.id===version)&&<DropdownMenuRadioItem value={version}>Versjon {template.versionNumber}</DropdownMenuRadioItem>}{versions.data?.versions.map(item=><DropdownMenuRadioItem key={item.id} value={item.id} className="whitespace-normal break-words">Versjon {item.version} · {item.name}</DropdownMenuRadioItem>)}<DropdownMenuRadioItem value="original">Opprinnelig kildeinnhold</DropdownMenuRadioItem></DropdownMenuRadioGroup>{(versionCursor||versions.data?.nextCursor||versions.error)&&<DropdownMenuSeparator/>}{versionCursor&&<DropdownMenuItem onSelect={event=>{event.preventDefault();setVersionCursor(null);}}>Nyeste versjoner</DropdownMenuItem>}{versions.data?.nextCursor&&<DropdownMenuItem disabled={versions.loading} onSelect={event=>{event.preventDefault();setVersionCursor(versions.data!.nextCursor);}}>Eldre versjoner</DropdownMenuItem>}{versions.error&&<DropdownMenuItem onSelect={event=>{event.preventDefault();versions.reload();}}>Prøv å laste versjoner igjen</DropdownMenuItem>}</DropdownMenuContent></DropdownMenu>{(template.archived||template.programArchived)&&<Badge variant="secondary">{template.programArchived?'Arkivert oppsett':'Arkivert økt'}</Badge>}</div>
   {versions.error&&<ErrorState message={versions.error} retry={versions.reload}/>}
   {archiveError&&<ErrorState message={archiveError} retry={()=>void archive()}/>}
   <div className="grid min-w-0 gap-6">
    {version==='original'&&<p className="prose-note">Dette er opprinnelig kildeinnhold. Åpne en innholdsversjon for å registrere en gjennomføring.</p>}
    {error&&<ErrorState message={error} retry={retry?()=>void saveOrder(retry.order,retry.revision):resource.reload}/>}
    <SectionDisclosure title="Øvelser" headingLevel={2} defaultOpen icon={<ClipboardList aria-hidden="true"/>}>
     <WorkoutExercises exercises={template.exercises} format={template.format} exerciseOrder={pendingOrder??template.exerciseOrder} pending={pendingOrder!==null||archiving} onOrderChange={!version&&active?order=>void saveOrder(order):undefined}/>
    </SectionDisclosure>
    <SectionDisclosure title="Gjennomføringer" headingLevel={2} defaultOpen icon={<History aria-hidden="true"/>}>
     <div className="grid min-w-0 gap-3"><p className="subtle">{template.executionCount} gjennomføringer totalt. Manuelle registreringer og koblede Garmin-aktiviteter telles én gang når de gjelder samme trening.</p>{executions.loading&&<Loading/>}{executions.error&&<ErrorState message={executions.error} retry={executions.reload}/>}{executions.data&&(executions.data.executions.length?<WorkoutExecutionHistory executions={executions.data.executions} onSaved={reload}/>:<p className="subtle">Ingen manuelle gjennomføringer ennå.</p>)}<div className="flex flex-wrap gap-2">{executionCursor&&<Button variant="outline" onClick={()=>setExecutionCursor(null)}>Nyeste gjennomføringer</Button>}{executions.data?.nextCursor&&<Button variant="outline" onClick={()=>setExecutionCursor(executions.data!.nextCursor)}>Eldre gjennomføringer</Button>}</div></div>
    </SectionDisclosure>
    <SectionDisclosure title="Koblede aktiviteter" headingLevel={2} defaultOpen icon={<Activity aria-hidden="true"/>}>
     <div className="grid min-w-0 gap-3"><p className="subtle">Importerte aktiviteter du har koblet til økten. En kobling bekrefter ikke utførte øvelsesverdier.</p>{activities.loading&&<Loading/>}{activities.error&&<ErrorState message={activities.error} retry={activities.reload}/>}{activities.data&&(activities.data.activities.length?activities.data.activities.map(activity=><Link className="data-row min-w-0 gap-3" href={`/history/${activity.localDate}`} key={activity.id}><span className="min-w-0 break-words">{activity.name}<br/><span className="subtle">{formatDate(activity.localDate,false)}</span></span><span className="shrink-0 text-sm">{duration(activity.durationSeconds)}</span></Link>):<p className="subtle">Ingen koblede aktiviteter ennå.</p>)}<div className="flex flex-wrap gap-2">{cursor&&<Button variant="outline" onClick={()=>setCursor(null)}>Til starten</Button>}{activities.data?.nextCursor&&<Button variant="outline" onClick={()=>setCursor(activities.data!.nextCursor)}>Neste aktiviteter</Button>}</div></div>
    </SectionDisclosure>
   </div>
   {editing&&<WorkoutEditor template={template} onClose={()=>setEditing(false)} onSaved={()=>{setEditing(false);currentVersion();}}/>}
   {using&&<WorkoutExecutionEditor template={template} onClose={()=>setUsing(false)} onSaved={()=>{setUsing(false);reload();}}/>}
  </>}
 </>;
}
