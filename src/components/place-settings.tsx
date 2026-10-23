"use client";

import { useMemo, useState, type FormEvent } from "react";
import { MapPin, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ZodError } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel, FieldDescription } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Loading, Panel, timeLabel } from "@/components/common";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api-client";
import { getStayTimeOptions, resolveStayTime } from "@/lib/stay-time";
import { placeInputSchema, type Place, type Stay } from "@/contracts";

function PlaceEditor({ place, onSaved }: { place?: Place; onSaved: () => void }) {
  const [name, setName] = useState(place?.name ?? ""); const [latitude, setLatitude] = useState(place?.latitude?.toString() ?? ""); const [longitude, setLongitude] = useState(place?.longitude?.toString() ?? ""); const [zone, setZone] = useState(place?.timeZone ?? "Europe/Oslo"); const [favorite, setFavorite] = useState(place?.favorite ?? true); const [pending, setPending] = useState(false); const [error, setError] = useState(""); const [open, setOpen] = useState(false);
  async function save(e: FormEvent) { e.preventDefault(); setPending(true); setError(""); try { const input = placeInputSchema.parse({ name, latitude: latitude.trim() ? Number(latitude) : null, longitude: longitude.trim() ? Number(longitude) : null, timeZone: zone, favorite }); await api<Place>(place ? `places/${place.id}` : "places", { method: place ? "PATCH" : "POST", body: JSON.stringify(input) }); toast.success("Stedet er lagret."); onSaved(); setOpen(false); } catch (e) { setError(e instanceof ZodError ? "Kontroller stedets navn og koordinater. Breddegrad må være mellom −90 og 90, og lengdegrad mellom −180 og 180." : e instanceof Error ? e.message : "Stedet ble ikke lagret. Prøv igjen."); } finally { setPending(false); } }
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="outline" size="sm">{place ? <Pencil data-icon="inline-start"/> : <Plus data-icon="inline-start"/>}{place ? "Rediger" : "Legg til sted"}</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>{place ? "Rediger sted" : "Nytt sted"}</DialogTitle></DialogHeader><form onSubmit={save}><FieldGroup><Field><FieldLabel htmlFor={`name-${place?.id ?? "new"}`}>Navn</FieldLabel><Input id={`name-${place?.id ?? "new"}`} value={name} onChange={(e) => setName(e.target.value)} required maxLength={120}/></Field><div className="equal-columns"><Field><FieldLabel htmlFor="latitude">Breddegrad</FieldLabel><Input id="latitude" type="number" step="any" min={-90} max={90} value={latitude} onChange={(e) => setLatitude(e.target.value)}/></Field><Field><FieldLabel htmlFor="longitude">Lengdegrad</FieldLabel><Input id="longitude" type="number" step="any" min={-180} max={180} value={longitude} onChange={(e) => setLongitude(e.target.value)}/></Field></div><FieldDescription>Koordinater trengs for å hente vær for stedet. Stedsnavnet sendes ikke til værtjenesten. Du kan legge til koordinatene senere.</FieldDescription><Field><FieldLabel htmlFor="place-zone">Tidssone</FieldLabel><Input id="place-zone" value={zone} onChange={(e) => setZone(e.target.value)} required/><FieldDescription>Bruk for eksempel Europe/Oslo eller America/New_York.</FieldDescription></Field><Field orientation="horizontal"><Switch id="favorite" checked={favorite} onCheckedChange={setFavorite}/><FieldLabel htmlFor="favorite">Lagre som favoritt</FieldLabel></Field>{error && <ErrorState message={error}/>}<Button disabled={pending} type="submit">{pending ? "Lagrer …" : "Lagre sted"}</Button></FieldGroup></form></DialogContent></Dialog>;
}
export function PlaceSettings() {
  const resource = useResource<{ places: Place[]; stays: Stay[] }>("places");
  const [placeId, setPlaceId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [startOccurrence, setStartOccurrence] = useState("");
  const [endOccurrence, setEndOccurrence] = useState("");
  const [kind, setKind] = useState("both");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const selectedPlace = resource.data?.places.find((place) => place.id === placeId);
  const startOptions = useMemo(() => selectedPlace ? getStayTimeOptions(start, selectedPlace.timeZone) : [], [start, selectedPlace]);
  const endOptions = useMemo(() => selectedPlace ? getStayTimeOptions(end, selectedPlace.timeZone) : [], [end, selectedPlace]);
  async function stay(e: FormEvent) {
    e.preventDefault();
    setPending(true);
    setError("");
    try {
      if (!selectedPlace) throw new Error("Velg stedet for oppholdet.");
      const startAt = resolveStayTime(start, selectedPlace.timeZone, startOccurrence);
      const endAt = end ? resolveStayTime(end, selectedPlace.timeZone, endOccurrence) : null;
      if (endAt && Date.parse(endAt) <= Date.parse(startAt)) throw new Error("Slutten må være etter starten. Kontroller dato, tid og eventuelt første eller andre gang ved overgang til vintertid.");
      await api("stays", { method: "POST", body: JSON.stringify({ placeId, startAt, endAt, kind, confirmed: true }) });
      toast.success("Oppholdet er lagret.");
      resource.reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Oppholdet ble ikke lagret. Kontroller perioden og prøv igjen.");
    } finally {
      setPending(false);
    }
  }
  async function archive(place: Place) {
    try {
      await api(`places/${place.id}`, { method: "PATCH", body: JSON.stringify({ archived: !place.archived }) });
      resource.reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Stedet ble ikke endret. Prøv igjen.");
    }
  }
  return <Panel title="Steder og opphold" description="Lagre faste steder og steder du besøker én gang. Legg til et opphold for å knytte vær til hvor du var.">
    <div className="stack">
      {resource.loading && <Loading/>}
      {resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
      {resource.data?.places.length ? resource.data.places.map((place) => <div className="data-row" key={place.id}>
        <div><div className="wrap"><MapPin className="size-4"/><strong>{place.name}</strong>{place.archived && <Badge variant="outline">Arkivert</Badge>}</div><p className="subtle">{place.favorite ? "Favoritt" : "Engangssted"} · versjon {place.version} · {place.timeZone}</p></div>
        <div className="wrap"><PlaceEditor place={place} onSaved={resource.reload}/><Button size="sm" variant="ghost" onClick={() => void archive(place)}>{place.archived ? "Gjenopprett" : "Arkiver"}</Button></div>
      </div>) : resource.data && <EmptyState title="Hvor pleier du å være?">Legg til et sted, så kan du velge det når du registrerer en dag eller natt.</EmptyState>}
      <div><PlaceEditor onSaved={resource.reload}/></div>
      {!!resource.data?.places.some((place) => !place.archived) && <form onSubmit={stay}><FieldGroup>
        <h3 className="section-label">Registrer opphold</h3>
        <Field><FieldLabel>Sted</FieldLabel><Select value={placeId} onValueChange={(value) => { setPlaceId(value); setStartOccurrence(""); setEndOccurrence(""); setError(""); }}><SelectTrigger aria-label="Sted for opphold"><SelectValue placeholder="Velg sted"/></SelectTrigger><SelectContent><SelectGroup>{resource.data.places.filter((place) => !place.archived).map((place) => <SelectItem key={place.id} value={place.id}>{place.name}</SelectItem>)}</SelectGroup></SelectContent></Select>
          <FieldDescription>{selectedPlace ? `Skriv klokkeslett slik de var på stedet (${selectedPlace.timeZone}).` : "Velg et sted først. Tidene følger stedets tidssone."}</FieldDescription>
        </Field>
        <div className="equal-columns">
          <Field><FieldLabel htmlFor="stay-start">Fra (stedets tid)</FieldLabel><Input id="stay-start" type="datetime-local" required value={start} onChange={(e) => { setStart(e.target.value); setStartOccurrence(""); setError(""); }}/>
            {startOptions.length > 1 && <><FieldDescription>Dette klokkeslettet forekommer to ganger. Velg når oppholdet startet.</FieldDescription><Select value={startOccurrence} onValueChange={(value) => { setStartOccurrence(value); setError(""); }}><SelectTrigger aria-label="Velg tidspunkt for starten"><SelectValue placeholder="Velg første eller andre gang"/></SelectTrigger><SelectContent><SelectGroup>{startOptions.map((option, index) => <SelectItem key={option.instant} value={option.instant}>{index === 0 ? "Første gang" : "Andre gang"} ({option.offset})</SelectItem>)}</SelectGroup></SelectContent></Select></>}
          </Field>
          <Field><FieldLabel htmlFor="stay-end">Til (valgfritt, stedets tid)</FieldLabel><Input id="stay-end" type="datetime-local" value={end} onChange={(e) => { setEnd(e.target.value); setEndOccurrence(""); setError(""); }}/>
            {endOptions.length > 1 && <><FieldDescription>Dette klokkeslettet forekommer to ganger. Velg når oppholdet sluttet.</FieldDescription><Select value={endOccurrence} onValueChange={(value) => { setEndOccurrence(value); setError(""); }}><SelectTrigger aria-label="Velg tidspunkt for slutten"><SelectValue placeholder="Velg første eller andre gang"/></SelectTrigger><SelectContent><SelectGroup>{endOptions.map((option, index) => <SelectItem key={option.instant} value={option.instant}>{index === 0 ? "Første gang" : "Andre gang"} ({option.offset})</SelectItem>)}</SelectGroup></SelectContent></Select></>}
          </Field>
        </div>
        <Field><FieldLabel>Gjelder</FieldLabel><Select value={kind} onValueChange={setKind}><SelectTrigger aria-label="Dag eller natt for oppholdet"><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="both">Dag og natt</SelectItem><SelectItem value="day">Dagsted</SelectItem><SelectItem value="night">Sovested</SelectItem></SelectGroup></SelectContent></Select></Field>
        <FieldDescription>Velg hvor og når du var der. La slutten stå tom så lenge oppholdet pågår.</FieldDescription>
        {error && <ErrorState message={error}/>}
        <Button type="submit" disabled={pending || !placeId}>{pending ? "Lagrer …" : "Bekreft opphold"}</Button>
      </FieldGroup></form>}
      {!!resource.data?.stays.length && <p className="subtle">Lagrede opphold vises i nettleserens tidssone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</p>}
      {resource.data?.stays.map((stay) => <div className="data-row" key={stay.id}><div><strong>{stay.placeName ?? resource.data?.places.find((place) => place.id === stay.placeId)?.name ?? "Sted"}</strong><p className="subtle">{timeLabel(stay.startAt)} – {stay.endAt ? timeLabel(stay.endAt) : "Pågående opphold"}</p></div><Badge variant="outline">{stay.kind === "night" ? "Sovested" : stay.kind === "day" ? "Dagsted" : "Dag og natt"}</Badge></div>)}
    </div>
  </Panel>;
}
