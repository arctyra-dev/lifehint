"use client";

import { useId, useMemo, useState, type FormEvent } from "react";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ErrorState } from "@/components/common";
import { getStayTimeOptions, resolveStayTime } from "@/lib/stay-time";
import { api } from "@/lib/api-client";
import type { EntryKind, Place } from "@/contracts";

export function StayEditor({ places, date, kind, initialPlaceId, onSaved }: { places: Place[]; date: string; kind: EntryKind; initialPlaceId?: string | null; onSaved: () => void }) {
  const id = useId(); const [open, setOpen] = useState(false);
  const [placeId, setPlaceId] = useState(initialPlaceId ?? places.find((place) => place.isDefault && !place.archived)?.id ?? "");
  const [start, setStart] = useState(""); const [end, setEnd] = useState("");
  const [startOccurrence, setStartOccurrence] = useState(""); const [endOccurrence, setEndOccurrence] = useState("");
  const [stayKind, setStayKind] = useState<string>(kind); const [pending, setPending] = useState(false); const [error, setError] = useState("");
  const selectedPlace = places.find((place) => place.id === placeId && !place.archived);
  const startOptions = useMemo(() => selectedPlace ? getStayTimeOptions(start, selectedPlace.timeZone) : [], [start, selectedPlace]);
  const endOptions = useMemo(() => selectedPlace ? getStayTimeOptions(end, selectedPlace.timeZone) : [], [end, selectedPlace]);
  function changeOpen(value: boolean) {
    if (pending) return;
    if (value) { setPlaceId(initialPlaceId ?? places.find((place) => place.isDefault && !place.archived)?.id ?? ""); setStayKind(kind); setError(""); }
    setOpen(value);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); event.stopPropagation(); setPending(true); setError("");
    try {
      if (!selectedPlace) throw new Error("Velg stedet for oppholdet.");
      const startAt = resolveStayTime(start, selectedPlace.timeZone, startOccurrence);
      const endAt = end ? resolveStayTime(end, selectedPlace.timeZone, endOccurrence) : null;
      if (endAt && Date.parse(endAt) <= Date.parse(startAt)) throw new Error("Slutten må være etter starten. Kontroller dato, tid og eventuelt første eller andre gang ved overgang til vintertid.");
      await api("stays", { method: "POST", body: JSON.stringify({ placeId, startAt, endAt, kind: stayKind, confirmed: true }) });
      toast.success("Oppholdet er lagret."); onSaved(); setOpen(false); setStart(""); setEnd(""); setStartOccurrence(""); setEndOccurrence("");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Oppholdet ble ikke lagret. Kontroller perioden og prøv igjen."); }
    finally { setPending(false); }
  }
  return <Dialog open={open} onOpenChange={changeOpen}><DialogTrigger asChild><Button type="button" variant="ghost" size="sm" disabled={!places.some((place) => !place.archived)}><Clock data-icon="inline-start"/>Registrer opphold</Button></DialogTrigger><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Registrer opphold</DialogTitle><DialogDescription>Angi når du faktisk var der. Oppholdet lagres separat fra registreringen for {date}.</DialogDescription></DialogHeader><form onSubmit={save}><FieldGroup>
    <Field><FieldLabel htmlFor={`${id}-place`}>Sted</FieldLabel><Select value={placeId} onValueChange={(value) => { setPlaceId(value); setStartOccurrence(""); setEndOccurrence(""); setError(""); }}><SelectTrigger id={`${id}-place`} aria-label="Sted for opphold"><SelectValue placeholder="Velg sted"/></SelectTrigger><SelectContent><SelectGroup>{places.filter((place) => !place.archived).map((place) => <SelectItem key={place.id} value={place.id}>{place.name}</SelectItem>)}</SelectGroup></SelectContent></Select><FieldDescription>{selectedPlace ? `Klokkeslett følger stedets tidssone (${selectedPlace.timeZone}).` : "Velg et sted først."}</FieldDescription></Field>
    <div className="equal-columns">
      <Field><FieldLabel htmlFor={`${id}-start`}>Fra (stedets tid)</FieldLabel><Input id={`${id}-start`} type="datetime-local" required value={start} onChange={(event) => { setStart(event.target.value); setStartOccurrence(""); setError(""); }}/>
        {startOptions.length > 1 && <><FieldDescription>Klokkeslettet forekommer to ganger. Velg når oppholdet startet.</FieldDescription><Select value={startOccurrence} onValueChange={(value) => { setStartOccurrence(value); setError(""); }}><SelectTrigger aria-label="Velg tidspunkt for starten"><SelectValue placeholder="Velg første eller andre gang"/></SelectTrigger><SelectContent><SelectGroup>{startOptions.map((option, index) => <SelectItem key={option.instant} value={option.instant}>{index === 0 ? "Første gang" : "Andre gang"} ({option.offset})</SelectItem>)}</SelectGroup></SelectContent></Select></>}
      </Field>
      <Field><FieldLabel htmlFor={`${id}-end`}>Til (valgfritt, stedets tid)</FieldLabel><Input id={`${id}-end`} type="datetime-local" value={end} onChange={(event) => { setEnd(event.target.value); setEndOccurrence(""); setError(""); }}/>
        {endOptions.length > 1 && <><FieldDescription>Klokkeslettet forekommer to ganger. Velg når oppholdet sluttet.</FieldDescription><Select value={endOccurrence} onValueChange={(value) => { setEndOccurrence(value); setError(""); }}><SelectTrigger aria-label="Velg tidspunkt for slutten"><SelectValue placeholder="Velg første eller andre gang"/></SelectTrigger><SelectContent><SelectGroup>{endOptions.map((option, index) => <SelectItem key={option.instant} value={option.instant}>{index === 0 ? "Første gang" : "Andre gang"} ({option.offset})</SelectItem>)}</SelectGroup></SelectContent></Select></>}
      </Field>
    </div>
    <Field><FieldLabel htmlFor={`${id}-kind`}>Gjelder</FieldLabel><Select value={stayKind} onValueChange={setStayKind}><SelectTrigger id={`${id}-kind`} aria-label="Dag eller natt for oppholdet"><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="night">Natt</SelectItem><SelectItem value="day">Dag</SelectItem><SelectItem value="both">Dag og natt</SelectItem></SelectGroup></SelectContent></Select></Field>
    <FieldDescription>La slutten stå tom så lenge oppholdet pågår.</FieldDescription>
    {error && <ErrorState message={error}/>}<Button type="submit" disabled={pending || !selectedPlace}>{pending ? "Lagrer …" : "Bekreft opphold"}</Button>
  </FieldGroup></form></DialogContent></Dialog>;
}
