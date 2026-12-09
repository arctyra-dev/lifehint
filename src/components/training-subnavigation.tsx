"use client";

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {useId,useState} from 'react';
import {ChevronDown,ChevronRight,ClipboardList,Dumbbell,ListTree} from 'lucide-react';
import type {WorkoutProgram,WorkoutTemplateSummary} from '@/domain/workouts';
import {Button} from './ui/button';
import {Sheet,SheetTrigger,SheetContent,SheetHeader,SheetTitle,SheetDescription} from './ui/sheet';
import styles from './training-subnavigation.module.css';

export function TrainingNavigation() {
  const path=usePathname();
  return <nav aria-label="Trening" className="flex flex-wrap gap-2">{[{href:'/training',label:'Økter',icon:ClipboardList},{href:'/training/exercises',label:'Øvelser',icon:Dumbbell}].map(({href,label,icon:Icon})=>{
    const selected=path===href||(href!=='/training'&&path.startsWith(`${href}/`));
    return <Button key={href} asChild variant={selected?'secondary':'ghost'} className="min-h-11"><Link href={href} aria-current={selected?'page':undefined}><Icon aria-hidden="true"/>{label}</Link></Button>;
  })}</nav>;
}

export interface TrainingMenuData {
  path:string; programs:WorkoutProgram[]; templates:WorkoutTemplateSummary[];
  loading:boolean;error?:string;retry:()=>void;
}

function SessionBranch({name,href,templates,active,path,onNavigate,archived=false}:{name:string;href?:string;templates:WorkoutTemplateSummary[];active:boolean;path:string;onNavigate?:()=>void;archived?:boolean}) {
  const id=useId(),[choice,setChoice]=useState<{path:string;open:boolean}|null>(null);
  const open=choice?.path===path?choice.open:active;
  return <li><div className={styles.branch}>
    <Button type="button" variant="ghost" size="icon" className="size-10 shrink-0" aria-expanded={open} aria-controls={id} aria-label={`${open?'Skjul':'Vis'} økter i ${name}`} onClick={()=>setChoice({path,open:!open})}>{open?<ChevronDown aria-hidden="true"/>:<ChevronRight aria-hidden="true"/>}</Button>
    {href?<Link href={href} onClick={onNavigate} aria-current={path===href?'page':undefined} className={styles.destination}>{name}{archived&&<span className={styles.note}>Arkivert</span>}</Link>:<span className={styles.destination}>{name}</span>}
  </div><ul id={id} hidden={!open} className={styles.children} aria-label={`Økter i ${name}`}>
    {templates.map(template=><li key={template.id}><Link href={`/training/workouts/${template.id}`} onClick={onNavigate} aria-current={path===`/training/workouts/${template.id}`?'page':undefined}>{template.name}{template.archived&&<span className={styles.note}>Arkivert</span>}</Link></li>)}
    {templates.length===0&&<li className={styles.empty}>Ingen økter ennå</li>}
  </ul></li>;
}

export function TrainingSubnavigation({path,programs,templates,loading,error,retry,onNavigate}:{onNavigate?:()=>void}&TrainingMenuData) {
  const current=templates.find(template=>path===`/training/workouts/${template.id}`);
  const ungrouped=templates.filter(template=>template.programId==null);
  return <ul className={styles.list} data-slot="sidebar-menu-sub" aria-label="Treningshierarki">
    <li><Link href="/training" onClick={onNavigate} aria-current={path==='/training'?'page':undefined}>Økter</Link></li>
    {programs.map(program=><SessionBranch key={program.id} name={program.name} href={`/training/programs/${program.id}`} templates={templates.filter(template=>template.programId===program.id)} active={path===`/training/programs/${program.id}`||current?.programId===program.id} path={path} onNavigate={onNavigate} archived={program.archived}/>)}
    {ungrouped.length>0&&<SessionBranch name="Uten oppsett" templates={ungrouped} active={!!current&&current.programId==null} path={path} onNavigate={onNavigate}/>}
    <li><Link href="/training/exercises" onClick={onNavigate} aria-current={path.startsWith('/training/exercises')?'page':undefined}>Øvelser</Link></li>
    {loading&&<li className={styles.empty}>Henter oppsett …</li>}
    {error&&<li className={styles.empty}>Kunne ikke hente oppsettene.<Button type="button" variant="link" size="sm" className="px-0" onClick={retry}>Prøv igjen</Button></li>}
  </ul>;
}

export function TrainingMobileMenu(props:TrainingMenuData) {
  const [open,setOpen]=useState(false);
  return <Sheet open={open} onOpenChange={setOpen}><SheetTrigger asChild><Button type="button" variant="outline" className="min-h-11 lg:hidden" aria-label="Åpne treningsmeny"><ListTree aria-hidden="true"/>Treningsmeny</Button></SheetTrigger><SheetContent side="left" className="w-[min(90vw,24rem)] overflow-y-auto"><SheetHeader><SheetTitle>Treningsmeny</SheetTitle><SheetDescription>Oppsett og økter</SheetDescription></SheetHeader><nav className="px-4 pb-6" aria-label="Treningsmeny"><TrainingSubnavigation {...props} onNavigate={()=>setOpen(false)}/></nav></SheetContent></Sheet>;
}
