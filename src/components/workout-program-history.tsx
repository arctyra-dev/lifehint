"use client";
import {useState} from 'react';
import Link from 'next/link';
import type {WorkoutProgramVersion} from '@/domain/workout-versioning';
import {useResource} from '@/hooks/use-resource';
import {Button} from './ui/button';
import {Badge} from './ui/badge';
import {ErrorState,Loading} from './common';

export function WorkoutProgramHistory({programId}:{programId:string}){
 const [open,setOpen]=useState(false),[cursor,setCursor]=useState<string|null>(null);
 const resource=useResource<{versions:WorkoutProgramVersion[];nextCursor:string|null}>(open?`workout-programs/${programId}/versions${cursor?`?cursor=${encodeURIComponent(cursor)}`:''}`:null);
 return <section aria-label="Oppsettets versjonshistorikk" className="grid min-w-0 gap-3"><Button variant="outline" aria-expanded={open} onClick={()=>setOpen(!open)}>Oppsettets versjonshistorikk</Button>{open&&<>{resource.loading&&<Loading/>}{resource.error&&<ErrorState message={resource.error} retry={resource.reload}/>}{resource.data?.versions.map(version=><article key={version.id} className="grid min-w-0 gap-3 rounded-lg border p-4"><h3 className="break-words font-medium">{version.name} <Badge variant="outline">Versjon {version.version}</Badge></h3><p className="subtle">{new Intl.DateTimeFormat('nb-NO',{dateStyle:'medium',timeStyle:'short'}).format(new Date(version.createdAt))}</p>{version.members.length?<ul className="grid gap-2">{version.members.map(member=><li key={member.templateId}><Link className="break-words underline" href={`/training/workouts/${member.templateId}?version=${member.versionId}`}>{member.name} · versjon {member.versionNumber}</Link></li>)}</ul>:<p className="subtle">Ingen økter i denne versjonen.</p>}</article>)}<div className="flex flex-wrap gap-2">{cursor&&<Button variant="outline" onClick={()=>setCursor(null)}>Nyeste oppsettsversjoner</Button>}{resource.data?.nextCursor&&<Button variant="outline" onClick={()=>setCursor(resource.data!.nextCursor)}>Eldre oppsettsversjoner</Button>}</div></>}</section>;
}
