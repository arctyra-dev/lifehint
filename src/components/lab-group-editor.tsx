"use client";
import {useId,useState,type FormEvent} from 'react';
import {Pencil,Plus} from 'lucide-react';
import {toast} from 'sonner';
import type {LabResultGroup} from '@/contracts';
import {useLabRequest} from '@/hooks/use-lab-request';
import {api,RequestError} from '@/lib/api-client';
import {useDraftGuard} from './navigation-guard';
import {Button} from './ui/button';
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from './ui/dialog';
import {Field,FieldLabel} from './ui/field';
import {Input} from './ui/input';
import {ErrorState} from './common';
export function LabGroupEditor({group,onSaved}:{group?:LabResultGroup;onSaved?:()=>void}){
 const id=useId(),send=useLabRequest();
 const [open,setOpen]=useState(false),[name,setName]=useState(group?.name??''),[baseline,setBaseline]=useState(group?.name??''),[revision,setRevision]=useState(group?.revision),[pending,setPending]=useState(false),[error,setError]=useState(''),[conflict,setConflict]=useState(false),[latest,setLatest]=useState<LabResultGroup|null>(null);
 const dirty=open&&name!==baseline;useDraftGuard(dirty);
 function changeOpen(next:boolean){if(pending)return;if(!next&&dirty&&!window.confirm('Du har endringer som ikke er lagret. Vil du forkaste dem?'))return;if(next){setName(group?.name??'');setBaseline(group?.name??'');setRevision(group?.revision);setError('');setConflict(false);setLatest(null);}setOpen(next);}
 async function save(event:FormEvent){event.preventDefault();if(!name.trim()||conflict)return;setPending(true);setError('');try{
  await send(group?`lab-result-groups/${group.id}`:'lab-result-groups',group?'PATCH':'POST',{name:name.trim(),...(group?{expectedRevision:revision}:{})});setBaseline(name);setOpen(false);toast.success(group?'Gruppenavnet er lagret.':'Gruppen er opprettet.');onSaved?.();
 }catch(failure){if(failure instanceof RequestError&&failure.status===409)setConflict(true);setError(failure instanceof Error?failure.message:'Gruppen ble ikke lagret. Utkastet er beholdt.');}finally{setPending(false);}}
 async function fetchLatest(){setPending(true);try{const result=await api<{groups:LabResultGroup[]}>('lab-result-groups');setLatest(result.groups.find(item=>item.id===group?.id)??null);}catch(failure){setError(failure instanceof Error?failure.message:'Gruppene kunne ikke hentes.');}finally{setPending(false);}}
 return <Dialog open={open} onOpenChange={changeOpen}><DialogTrigger asChild><Button type="button" variant="outline" size="sm" aria-label={group?`Gi gruppen ${group.name} nytt navn`:'Opprett gruppe'}>{group?<Pencil aria-hidden="true"/>:<Plus aria-hidden="true"/>}{group?'Gi nytt navn':'Opprett gruppe'}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{group?'Gi gruppen nytt navn':'Opprett gruppe'}</DialogTitle><DialogDescription>Gi gruppen et navn du velger selv. Du velger hvilke prøvesvar som skal ligge her.</DialogDescription></DialogHeader><form onSubmit={save} className="flex min-w-0 flex-col gap-4"><Field><FieldLabel htmlFor={id}>Gruppenavn</FieldLabel><Input id={id} value={name} onChange={event=>setName(event.target.value)} maxLength={200} required disabled={pending}/></Field>{error&&<ErrorState message={error}/>} {conflict&&<div className="flex flex-col gap-3"><p className="subtle">Gruppen er endret i en annen økt. Ditt utkast er beholdt.</p><Button type="button" variant="outline" disabled={pending} onClick={()=>void fetchLatest()}>Hent nyeste gruppe</Button>{latest&&<><p className="break-words">Nyeste navn: {latest.name}</p><Button type="button" variant="outline" onClick={()=>{setRevision(latest.revision);setConflict(false);setError('');}}>Jeg har sammenlignet – behold mitt utkast</Button></>}</div>}<div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending||conflict||!name.trim()}>{pending?'Lagrer …':group?'Lagre gruppenavn':'Opprett gruppe'}</Button><Button type="button" variant="ghost" disabled={pending} onClick={()=>setOpen(false)}>Avbryt</Button></div></form></DialogContent></Dialog>;
}
