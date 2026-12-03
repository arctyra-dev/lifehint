"use client";
import {useRef,useState} from "react";
import {MapPin,Plus} from "lucide-react";
import type {DayView,EntryKind,Place} from "@/contracts";
import {Button} from "./ui/button";
import {Dialog,DialogContent,DialogDescription,DialogHeader,DialogTitle,DialogTrigger} from "./ui/dialog";
import {Select,SelectContent,SelectGroup,SelectItem,SelectTrigger,SelectValue} from "./ui/select";
import {PlaceEditor} from "./place-settings";
import styles from "./registration-place-control.module.css";

export function RegistrationPlaceControl({places,place,confirmed,kind,onChange,onRefresh}:{places:Place[];place:string;timeZone:string;confirmed:boolean;date:string;kind:EntryKind;stays:DayView["stays"];onChange:(place:string)=>void;onRefresh:()=>void}){
 const [open,setOpen]=useState(false);
 const [editorOpen,setEditorOpen]=useState(false);
 const [selectOpen,setSelectOpen]=useState(false);
 const [createdPlace,setCreatedPlace]=useState<Place|null>(null);
 const badgeRef=useRef<HTMLButtonElement>(null);
 const selectRef=useRef<HTMLButtonElement>(null);
 const returnFocus=useRef<HTMLButtonElement|null>(null);
 const addingPlace=useRef(false);
 const availablePlaces=createdPlace&&!places.some(p=>p.id===createdPlace.id)?[...places,createdPlace]:places;
 const name=availablePlaces.find(p=>p.id===place)?.name??(place==="unknown"?"Velg sted":"Lagret sted");
 function select(value:string){
  setSelectOpen(false);
  if(value==="__add_place__"){returnFocus.current=selectRef.current;addingPlace.current=true;return;}
  onChange(value);setOpen(false);
 }
 return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button ref={badgeRef} type="button" size="sm" variant={place==="unknown"?"outline":"secondary"} className="journal-place-badge" title={name} aria-label={`${name} · endre sted for ${kind==="night"?"natten":"dagen"}`}><MapPin data-icon="inline-start"/><span className="truncate">{name}</span></Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Hvor {kind==="night"?"sov du":"var du"}?</DialogTitle><DialogDescription>Velg stedet som gjelder denne {kind==="night"?"natten":"dagen"}.</DialogDescription></DialogHeader><Select open={selectOpen} onOpenChange={setSelectOpen} value={confirmed?place:""} onValueChange={select}><SelectTrigger ref={selectRef} className={styles.select} aria-label="Velg sted"><SelectValue placeholder="Velg sted"/></SelectTrigger><SelectContent className={styles.options} position="popper" onCloseAutoFocus={event=>{if(addingPlace.current){event.preventDefault();addingPlace.current=false;setEditorOpen(true);}}}><SelectGroup><SelectItem value="unknown">Sted ikke oppgitt</SelectItem>{availablePlaces.filter(p=>!p.archived||p.id===place).map(p=><SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}<SelectItem value="__add_place__"><Plus aria-hidden="true"/>Legg til sted</SelectItem></SelectGroup></SelectContent></Select>{!confirmed&&<p role="status" className="subtle">Flere steder kan gjelde her. Velg stedet som gjaldt, eller bekreft at sted ikke er oppgitt.</p>}<PlaceEditor open={editorOpen} onOpenChange={setEditorOpen} hideTrigger onCloseAutoFocus={event=>{event.preventDefault();returnFocus.current?.focus();}} onSaved={saved=>{setCreatedPlace(saved);returnFocus.current=badgeRef.current;onChange(saved.id);setEditorOpen(false);setOpen(false);onRefresh();}}/></DialogContent></Dialog>;
}
