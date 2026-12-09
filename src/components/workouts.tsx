"use client";

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Plus, Archive, ArchiveRestore, Pencil, FolderOpen, ChevronDown, ChevronRight } from 'lucide-react';
import {Collapsible} from 'radix-ui';
import type { WorkoutProgram, WorkoutTemplateSummary } from '@/domain/workouts';
import {WorkoutProgramSort} from './workout-program-sort';
import type {ReactNode} from 'react';
import { groupWorkoutTemplates, type WorkoutTemplateGroup } from '@/domain/workout-groups';
import { useResource } from '@/hooks/use-resource';
import { useWorkoutRequest } from '@/hooks/use-workout-request';
import { EmptyState, ErrorState, Loading, PageHeading } from '@/components/common';
import { TrainingNavigation } from '@/components/training-subnavigation';
import { WorkoutEditor } from './workout-editor';
import {WorkoutProgramHistory} from './workout-program-history';
import { TrainingBreadcrumbs } from './training-breadcrumbs';
import { WorkoutProgramEditor } from './workout-program-editor';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {Tooltip,TooltipTrigger,TooltipContent} from './ui/tooltip';

export function Workouts({programId}:{programId?:string}) {
  const resource = useResource<{ templates: WorkoutTemplateSummary[] }>('workout-templates');
  const programResource = useResource<{ programs: WorkoutProgram[] }>('workout-programs');
  const reloadTemplates = resource.reload, reloadPrograms = programResource.reload;
  useEffect(() => {
    const refresh = () => { reloadTemplates(); reloadPrograms(); };
    window.addEventListener('lifehint:agent-training-changed', refresh);
    return () => window.removeEventListener('lifehint:agent-training-changed', refresh);
  }, [reloadTemplates, reloadPrograms]);
  const programs = programResource.data?.programs ?? [];
  const activePrograms = programs.filter(program => !program.archived);
  const [creating, setCreating] = useState<{ programId: string | null } | null>(null);
  const [editingProgram, setEditingProgram] = useState<{ program?: WorkoutProgram } | null>(null);
  const [archived, setArchived] = useState(false);
  const [programOpen, setProgramOpen] = useState<Record<string, boolean>>({});
  const scopedProgram=programId?programs.find(program=>program.id===programId):undefined;
  const effectiveArchived=!!scopedProgram?.archived||archived;
  const groups = groupWorkoutTemplates(resource.data?.templates ?? [], programs, effectiveArchived).filter(group=>!programId||group.program?.id===programId);
  function reload() { resource.reload(); programResource.reload(); window.dispatchEvent(new Event('lifehint:training-changed')); }

  function renderGroup(group:WorkoutTemplateGroup,handle?:ReactNode){return group.program ? <WorkoutProgramSection key={group.program.id} program={group.program} templates={group.templates} isPage={!!programId} open={programOpen[group.program.id]??!!programId} onOpenChange={open=>setProgramOpen(current=>({...current,[group.program!.id]:open}))} onCreate={() => setCreating({ programId: group.program!.id })} onRename={() => setEditingProgram({ program: group.program! })} onSaved={reload} sortHandle={handle}/> : <section key="ungrouped" aria-label="Økter uten oppsett" className="grid min-w-0 gap-4"><h2 className="text-xl font-semibold">Økter uten oppsett</h2><div className="grid min-w-0 gap-4">{group.templates.map(template => <WorkoutCard key={template.id} template={template}/>)}</div></section>;}

  return <>
    {programId&&<TrainingBreadcrumbs program={scopedProgram} current={scopedProgram?undefined:'Treningsoppsett'}/>}
    <PageHeading title={programId?scopedProgram?.name??'Treningsoppsett':'Trening'} titleAction={programId&&scopedProgram?<RenameControl onClick={()=>setEditingProgram({program:scopedProgram})}/>:undefined} description={programId?undefined:'Treningsøkter, oppsett og øvelser.'} action={<div className="flex min-w-0 flex-wrap gap-2">{!programId&&<Button variant="outline" onClick={() => setEditingProgram({})}><FolderOpen data-icon="inline-start"/>Nytt oppsett</Button>}{(!programId||scopedProgram&&!scopedProgram.archived)&&<Button onClick={() => setCreating({ programId: programId??null })}><Plus data-icon="inline-start"/>Ny treningsøkt</Button>}</div>}/>
    {!programId&&<TrainingNavigation/>}
    {!scopedProgram?.archived&&<div className="flex flex-wrap gap-2" role="group" aria-label="Vis treningsøkter"><Button variant={archived ? 'outline' : 'secondary'} aria-pressed={!archived} onClick={() => setArchived(false)}>Aktive</Button><Button variant={archived ? 'secondary' : 'outline'} aria-pressed={archived} onClick={() => setArchived(true)}><Archive data-icon="inline-start"/>Arkiverte</Button></div>}
    {(resource.loading || programResource.loading) && <Loading/>}
    {resource.error && <ErrorState message={resource.error} retry={reload}/>}
    {programResource.error && <ErrorState message={programResource.error} retry={reload}/>}
    {resource.data && !programResource.loading && <div className="grid min-w-0 gap-7">
      {programId?groups.map(group=><div key={group.program?.id??"ungrouped"}>{renderGroup(group)}</div>):<WorkoutProgramSort programs={programs} groups={groups} renderGroup={renderGroup} onSaved={reload}/>}
      {programId&&!scopedProgram&&!programResource.error?<EmptyState title="Treningsoppsettet finnes ikke">Oppsettet kan være fjernet, eller du har ikke tilgang. <Link href="/training" className="underline">Til Trening</Link></EmptyState>:groups.length === 0&&<EmptyState title={archived ? 'Ingen arkiverte treningsøkter eller oppsett' : 'Ingen treningsøkter ennå'}>{archived ? 'Arkiverte økter og oppsett beholder koblinger og telling.' : 'Lag et oppsett eller en treningsøkt, og registrer gjennomføringer med egne verdier.'}</EmptyState>}
    </div>}
    {creating && <WorkoutEditor onProgramCreated={reload} programs={activePrograms} initialProgramId={creating.programId} onClose={() => setCreating(null)} onSaved={savedProgramId => { if(savedProgramId)setProgramOpen(current=>({...current,[savedProgramId]:true})); setCreating(null); setArchived(false); reload(); }}/>}
    {editingProgram && <WorkoutProgramEditor program={editingProgram.program} onClose={() => setEditingProgram(null)} onSaved={() => { if (!editingProgram.program) setArchived(false); setEditingProgram(null); reload(); }}/>}
  </>;
}

function ArchiveControl({archived,pending,label,onClick}:{archived:boolean;pending:boolean;label:string;onClick:()=>void}){
  return <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-sm" className="relative z-10 size-10 text-muted-foreground sm:size-8" disabled={pending} aria-label={label} onClick={onClick}>{archived?<ArchiveRestore aria-hidden="true"/>:<Archive aria-hidden="true"/>}</Button></TooltipTrigger><TooltipContent>{pending?'Lagrer …':label}</TooltipContent></Tooltip>;
}

function RenameControl({onClick,disabled=false}:{onClick:()=>void;disabled?:boolean}){
  return <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon-sm" className="relative z-10 size-10 shrink-0 text-muted-foreground sm:size-8" disabled={disabled} aria-label="Endre navn" onClick={onClick}><Pencil aria-hidden="true"/></Button></TooltipTrigger><TooltipContent>Endre navn</TooltipContent></Tooltip>;
}

function WorkoutProgramSection({ program, templates, onCreate, onRename, onSaved,isPage=false,sortHandle,open,onOpenChange }: { program: WorkoutProgram; templates: WorkoutTemplateSummary[]; onCreate: () => void; onRename: () => void; onSaved: () => void;isPage?:boolean;sortHandle?:ReactNode;open:boolean;onOpenChange:(open:boolean)=>void }) {
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const busy = useRef(false), send = useWorkoutRequest();
  async function archive() {
    if (busy.current) return;
    busy.current = true; setPending(true); setError('');
    try { await send(`workout-programs/${program.id}`, 'PATCH', { archived: !program.archived, expectedRevision: program.revision }); onSaved(); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Oppsettet ble ikke oppdatert. Prøv igjen.'); }
    finally { busy.current = false; setPending(false); }
  }
  return <Collapsible.Root open={open} onOpenChange={onOpenChange} asChild><section aria-label={`Oppsett ${program.name}`} className="min-w-0 overflow-hidden rounded-xl border bg-card">
    <header className="relative grid min-w-0 gap-3 bg-muted/40 p-4 data-[state=open]:border-b sm:p-5" data-state={open?'open':'closed'}>
      <div className="flex min-w-0 items-start justify-between gap-3"><div className="min-w-0">
        <div className="flex min-w-0 items-center gap-1"><h2 className="min-w-0 break-words text-xl font-semibold"><Collapsible.Trigger asChild><button type="button" disabled={pending} aria-label={`${open?'Skjul':'Vis'} økter i ${program.name}`} className="group inline-flex min-w-0 cursor-pointer items-center gap-2 text-left outline-none after:absolute after:inset-0 focus-visible:after:rounded-t-xl focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"><span className="min-w-0 break-words">{isPage?'Treningsøkter':program.name}</span><ChevronDown aria-hidden="true" className="size-4 shrink-0 transition-transform group-data-[state=open]:rotate-180"/></button></Collapsible.Trigger></h2>{!isPage&&<RenameControl disabled={pending} onClick={onRename}/>}</div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><p className="subtle">{templates.length} {templates.length === 1 ? 'treningsøkt' : 'treningsøkter'}</p>{program.archived && <Badge variant="outline">Arkivert oppsett</Badge>}</div>
        {!open&&templates.length>0&&<p className="mt-2 line-clamp-2 text-sm text-muted-foreground [overflow-wrap:anywhere]">{templates.slice(0,2).map(template=>template.name).join(' · ')}{templates.length>2&&` · +${templates.length-2}`}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-1">{sortHandle}<ArchiveControl archived={program.archived} pending={pending} label={program.archived?'Åpne oppsett igjen':'Arkiver oppsett'} onClick={()=>void archive()}/></div>
      </div>
      {!program.archived&&!isPage && <div className="relative z-10 w-fit"><Button variant="outline" disabled={pending} aria-label={`Ny økt i ${program.name}`} onClick={()=>{onOpenChange(true);onCreate();}}><Plus data-icon="inline-start"/>Ny økt</Button></div>}
      {error && <div className="relative z-10"><ErrorState message={error} retry={onSaved}/></div>}
    </header>
    <Collapsible.Content><div className="grid min-w-0 gap-4 p-3 sm:p-5">{templates.map(template => <WorkoutCard key={template.id} template={template}/>)}{templates.length === 0 && <p className="subtle py-3 text-center">Ingen treningsøkter i oppsettet ennå.</p>}<WorkoutProgramHistory key={`${program.revision}:${templates.map(item=>item.versionId).join(',')}`} programId={program.id}/></div></Collapsible.Content>
  </section></Collapsible.Root>;
}

function WorkoutCard({ template }: { template: WorkoutTemplateSummary }) {
  const preview=template.exercisePreview??[];
  const remaining=Math.max(0,(template.exerciseCount??preview.length)-preview.length);
  return <Card role="article" aria-label={template.name} className="relative min-w-0 gap-3 py-4 transition-colors hover:border-primary/40"><CardHeader className="flex min-w-0 flex-row items-start justify-between gap-3 px-4"><CardTitle className="min-w-0 flex-1 leading-6"><h3 className="break-words"><Link href={`/training/workouts/${template.id}`} className="outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring">{template.name}</Link></h3></CardTitle><Badge variant="outline" className="shrink-0 whitespace-nowrap">Versjon {template.versionNumber}</Badge></CardHeader>
    <CardContent className="grid min-w-0 gap-3 px-4">
      {preview.length>0?<ul aria-label="Øvelsessammendrag" className="grid min-w-0 gap-2">{preview.map((exercise,index)=><li key={index} className="min-w-0 text-sm leading-5"><span className="font-medium break-words">{exercise.name}</span>{exercise.details&&<span className="mt-0.5 block line-clamp-2 break-words text-muted-foreground">{exercise.details}</span>}</li>)}</ul>:<p className="subtle">Åpne økten for å se øvelsene.</p>}
      {remaining>0&&<p className="subtle">{remaining} {remaining===1?'øvelse til':'flere øvelser'}</p>}
      <div className="flex min-w-0 items-center justify-between gap-3 text-sm text-muted-foreground"><span>{template.executionCount} {template.executionCount === 1 ? 'gjennomføring' : 'gjennomføringer'}{template.archived?' · Arkivert økt':''}</span><ChevronRight aria-hidden="true" className="size-4 shrink-0"/></div>
    </CardContent>
  </Card>;
}
