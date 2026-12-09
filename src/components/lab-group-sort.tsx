"use client";

import {useEffect,useId,useRef,useState,type PointerEvent,type ReactNode} from 'react';
import {GripVertical} from 'lucide-react';
import type {LabResultGroup} from '@/domain/lab-groups';
import {reorderLabGroups,type LabGroupOrderInput} from '@/domain/lab-groups';
import {useLabRequest} from '@/hooks/use-lab-request';
import {RequestError} from '@/lib/api-client';
import {ErrorState} from './common';
import {Button} from './ui/button';
import {Tooltip,TooltipContent,TooltipTrigger} from './ui/tooltip';
import styles from './lab-group-sort.module.css';

type OrderAttempt=Omit<LabGroupOrderInput,'requestId'>;
interface Drag {
 pointerId:number;id:string;startY:number;startX:number;scrollY:number;maxScroll:number;x:number;y:number;moved:boolean;inside:boolean;
 expectedOrder:string[];visible:string[];target:string;bounds:{id:string;top:number;bottom:number}[];
}

export function LabGroupSort({groups,visibleIds=groups.map(item=>item.id),renderGroup,onSaved}:{groups:LabResultGroup[];visibleIds?:string[];renderGroup:(group:LabResultGroup,handle?:ReactNode)=>ReactNode;onSaved:()=>void}){
 const savedIds=groups.map(item=>item.id),base=savedIds.join(',');
 const [choice,setChoice]=useState<{base:string;ids:string[];confirmed?:LabResultGroup[]}|null>(null),[pending,setPending]=useState(false),[error,setError]=useState(''),[announcement,setAnnouncement]=useState('');
 const [preview,setPreview]=useState<{id:string;offset:number;target:string}|null>(null);
 const order=choice?.base===base?choice.ids:savedIds;
 const visible=order.filter(id=>visibleIds.includes(id));
 const sortable=visible.length>1;
 const list=useRef<HTMLDivElement>(null),cards=useRef(new Map<string,HTMLDivElement>()),handles=useRef(new Map<string,HTMLButtonElement>());
 const drag=useRef<Drag|null>(null),frame=useRef<number|null>(null),busy=useRef(false),attempt=useRef<OrderAttempt|null>(null),send=useLabRequest(),instructions=useId();
 const focus=useRef<string|null>(null);
 useEffect(()=>()=>{if(frame.current!==null)cancelAnimationFrame(frame.current);},[]);
 useEffect(()=>{
  if(pending||!focus.current)return;
  const id=focus.current;focus.current=null;
  const tick=requestAnimationFrame(()=>{handles.current.get(id)?.focus({preventScroll:true});handles.current.get(id)?.scrollIntoView({block:'nearest',behavior:'instant'});});
  return ()=>cancelAnimationFrame(tick);
 },[pending,choice]);

 async function save(input:OrderAttempt,id?:string){
  if(busy.current)return;busy.current=true;attempt.current=input;focus.current=id??focus.current;setPending(true);setError('');
  setChoice(current=>({base,ids:input.groupIds,confirmed:current?.confirmed}));
  try{
   const result=await send<{groups:LabResultGroup[]}>('lab-result-groups/order','PATCH',input);
   setChoice({base,ids:result.groups.map(item=>item.id),confirmed:result.groups});attempt.current=null;
   setAnnouncement('Rekkefølgen på gruppene er lagret.');onSaved();
  }catch(failure){
   setChoice(null);setAnnouncement('Flyttingen ble ikke lagret.');setError(failure instanceof Error?failure.message:'Rekkefølgen ble ikke lagret. Prøv igjen.');
   if(failure instanceof RequestError&&failure.status===409){attempt.current=null;onSaved();}
  }finally{busy.current=false;setPending(false);}
 }
 function commit(id:string,target:string){
  if(busy.current||error)return;
  const next=reorderLabGroups(order,id,target,visibleIds);
  if(next.every((value,index)=>value===order[index]))return;
  setAnnouncement(`Flytter ${groups.find(item=>item.id===id)?.name??'gruppe'} …`);
  void save({groupIds:next,expectedOrder:order},id);
 }
 function cancel(){drag.current=null;if(frame.current!==null)cancelAnimationFrame(frame.current);frame.current=null;setPreview(null);}
 function update(active:Drag){
  const rect=list.current?.getBoundingClientRect();active.inside=!!rect&&active.x>=rect.left&&active.x<=rect.right&&active.y>=rect.top-20&&active.y<=rect.bottom+20;
  if(active.inside){const y=active.y+window.scrollY;active.target=y<active.bounds[0].top?active.bounds[0].id:y>active.bounds.at(-1)!.bottom?active.bounds.at(-1)!.id:active.bounds.find(bound=>y>=bound.top&&y<=bound.bottom)?.id??active.target;}
  setPreview({id:active.id,offset:active.y-active.startY+window.scrollY-active.scrollY,target:active.target});
 }
 function scroll(){
  const active=drag.current;
  if(!active)return;
  const rect=list.current?.getBoundingClientRect();
  if(active.moved&&rect){
   const before=window.scrollY;
   // Keep the list under the pointer when the first or last group is reached.
   if(active.y<70){
    const step=Math.min(12,before,Math.max(0,Math.floor(active.y-rect.top)));
    if(step>0)window.scrollTo({top:before-step,behavior:'instant'});
   }else if(active.y>innerHeight-90){
    const step=Math.min(12,active.maxScroll-before,Math.max(0,Math.floor(rect.bottom-active.y)));
    if(step>0)window.scrollTo({top:before+step,behavior:'instant'});
   }
   if(before!==window.scrollY)update(active);
  }
  frame.current=requestAnimationFrame(scroll);
 }
 function start(event:PointerEvent<HTMLButtonElement>,id:string){
  if(busy.current||error||!sortable||event.button!==0||!event.isPrimary)return;
  event.preventDefault();event.currentTarget.focus({preventScroll:true});event.currentTarget.setPointerCapture(event.pointerId);
  // A profile refresh can confirm the order already shown while a drag is in progress.
  drag.current={pointerId:event.pointerId,id,startY:event.clientY,startX:event.clientX,scrollY:window.scrollY,maxScroll:Math.max(0,document.documentElement.scrollHeight-innerHeight),x:event.clientX,y:event.clientY,moved:false,inside:true,expectedOrder:order,visible,target:id,bounds:visible.map(id=>{const rect=cards.current.get(id)!.getBoundingClientRect();return {id,top:rect.top+window.scrollY,bottom:rect.bottom+window.scrollY};})};frame.current=requestAnimationFrame(scroll);
 }
 function move(event:PointerEvent<HTMLButtonElement>){const active=drag.current;if(!active||active.pointerId!==event.pointerId)return;if(!active.moved&&Math.hypot(event.clientX-active.startX,event.clientY-active.startY)<6)return;active.moved=true;active.x=event.clientX;active.y=event.clientY;update(active);}
 function finish(event:PointerEvent<HTMLButtonElement>){const active=drag.current;if(!active||active.pointerId!==event.pointerId)return;cancel();if(active.moved&&active.inside&&active.expectedOrder.join(',')===order.join(',')&&active.visible.join(',')===visible.join(','))commit(active.id,active.target);}
 return <>
  <p id={instructions} className="sr-only">Dra i håndtaket for å sortere gruppene. Med håndtaket i fokus kan du bruke piltastene, Home og End. Escape avbryter flytting.</p>
  <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
  {error&&<ErrorState message={error} retry={()=>{const input=attempt.current;if(input)void save(input);else{setError('');onSaved();}}}/>}
  <div ref={list} role="list" aria-label="Prøvesvargrupper i rekkefølge" aria-busy={pending} className="grid min-w-0 gap-7" onKeyDownCapture={event=>{if(event.key==='Escape'&&drag.current){event.preventDefault();event.stopPropagation();cancel();setAnnouncement('Flytting avbrutt.');}}}>
   {visible.map((id,index)=>{
    const saved=groups.find(item=>item.id===id)!;
    const confirmed=choice?.confirmed?.find(item=>item.id===id);
    // Renaming immediately after moving a group must use the acknowledged revision.
    const group=confirmed&&confirmed.revision>saved.revision?confirmed:saved;
    const handle=sortable?<Tooltip><TooltipTrigger asChild><Button ref={node=>{if(node)handles.current.set(id,node);else handles.current.delete(id);}} type="button" variant="ghost" size="icon-sm" className={`relative z-10 size-10 text-muted-foreground sm:size-8 ${styles.handle}`} aria-label={`Flytt gruppe ${group.name}`} aria-describedby={instructions} disabled={pending||!!error} onPointerDown={event=>start(event,id)} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel} onClick={event=>event.preventDefault()} onKeyDown={event=>{if(busy.current||drag.current||error)return;const target=event.key==='ArrowUp'?index-1:event.key==='ArrowDown'?index+1:event.key==='Home'?0:event.key==='End'?visible.length-1:null;if(target!==null){event.preventDefault();if(target>=0&&target<visible.length)commit(id,visible[target]);}}}><GripVertical aria-hidden="true"/></Button></TooltipTrigger><TooltipContent>Flytt gruppe</TooltipContent></Tooltip>:undefined;
    return <div role="listitem" key={id} ref={node=>{if(node)cards.current.set(id,node);else cards.current.delete(id);}} data-lab-group-id={id} className={styles.item} data-dragging={preview?.id===id||undefined} data-drop-before={preview?.target===id&&visible.indexOf(preview.id)>index||undefined} data-drop-after={preview?.target===id&&visible.indexOf(preview.id)<index||undefined} style={preview?.id===id?{transform:`translateY(${preview.offset}px)`}:undefined}>{renderGroup(group,handle)}</div>;
   })}
  </div>
 </>;
}
