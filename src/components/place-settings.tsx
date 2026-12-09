"use client";

import { useEffect, useId, useState, type ComponentProps, type FormEvent } from "react";
import { MapPin, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ZodError } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel, FieldDescription } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Command, CommandInput, CommandList, CommandGroup, CommandItem } from "@/components/ui/command";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Loading, Panel } from "@/components/common";
import { useSession } from "@/components/providers";
import { useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api-client";
import { placeInputSchema, type Place, type PlaceSearchResult } from "@/contracts";

function MapPreview({ latitude, longitude }: { latitude: number; longitude: number }) {
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController(); let objectUrl = "";
    fetch("/api/places/preview", { method: "POST", body: JSON.stringify({ latitude, longitude }), headers: { "Content-Type": "application/json" }, cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/png")) throw new Error("Kartet er utilgjengelig. Stedet kan fortsatt lagres.");
      const blob = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob); setImage(objectUrl);
    }).catch((reason: unknown) => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Kartet er utilgjengelig."); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [latitude, longitude]);
  return error ? <p className="subtle" role="status">{error}</p> : image ? (
    // This in-memory authenticated blob must bypass next/image and its shared cache.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={image} alt="Kart med markering av valgt sted" width={600} height={260} className="h-auto w-full rounded-md"/>
  ) : <p className="subtle" role="status">Henter kart …</p>;
}

export function PlaceEditor({ place, onSaved, open: controlledOpen, onOpenChange, hideTrigger = false, onCloseAutoFocus }: { place?: Place; onSaved: (saved: Place) => void; open?: boolean; onOpenChange?: (open: boolean) => void; hideTrigger?: boolean; onCloseAutoFocus?: ComponentProps<typeof DialogContent>["onCloseAutoFocus"] }) {
  const id = useId(); const { refresh } = useSession();
  const [internalOpen, setOpen] = useState(false);
  const [previousControlledOpen, setPreviousControlledOpen] = useState(controlledOpen);
  const open = controlledOpen ?? internalOpen;
  const [name, setName] = useState(place?.name ?? "");
  const [favorite, setFavorite] = useState(place?.favorite ?? true);
  const [isDefault, setIsDefault] = useState(place?.isDefault ?? false);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState<PlaceSearchResult | null>(null);
  const [searchState, setSearchState] = useState<{ query: string; results: PlaceSearchResult[]; error?: string }>({ query: "", results: [] });
  const [pending, setPending] = useState(false); const [error, setError] = useState("");
  function resetDraft() { setName(place?.name ?? ""); setFavorite(place?.favorite ?? true); setIsDefault(place?.isDefault ?? false); setQuery(""); setSelection(null); setSearchState({ query: "", results: [] }); setError(""); }
  if (controlledOpen !== previousControlledOpen) { setPreviousControlledOpen(controlledOpen); if (controlledOpen) resetDraft(); }
  const trimmedQuery = query.trim();
  useEffect(() => {
    if (!open || trimmedQuery.length < 3 || selection) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => {
      api<{ results: PlaceSearchResult[] }>("places/search", { method: "POST", body: JSON.stringify({ query: trimmedQuery }), signal: controller.signal }).then(
        (data) => { if (!controller.signal.aborted) setSearchState({ query: trimmedQuery, results: data.results.slice(0, 5) }); },
        (reason: unknown) => { if (!controller.signal.aborted) setSearchState({ query: trimmedQuery, results: [], error: reason instanceof Error ? reason.message : "Stedssøket er utilgjengelig. Prøv igjen." }); },
      );
    }, 300);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [open, trimmedQuery, selection]);
  function changeOpen(value: boolean) {
    if (pending) return;
    if (value) resetDraft();
    setOpen(value);
    onOpenChange?.(value);
  }
  async function save(event: FormEvent) {
    event.preventDefault(); event.stopPropagation(); setPending(true); setError("");
    try {
      if (!place && !selection) throw new Error("Søk etter et sted og velg et treff først.");
      if (query && !selection) throw new Error("Velg et søketreff, eller tøm søket for å beholde stedet.");
      const input = placeInputSchema.parse({ name: name.trim(), latitude: selection?.latitude ?? place?.latitude ?? null, longitude: selection?.longitude ?? place?.longitude ?? null, favorite, isDefault, geocoding: selection ? { provider: selection.provider, featureId: selection.featureId, address: selection.address } : place?.geocoding });
      const saved = await api<Place>(place ? `places/${place.id}` : "places", { method: place ? "PATCH" : "POST", body: JSON.stringify(input) });
      toast.success("Stedet er lagret."); onSaved(saved); refresh(); setOpen(false); onOpenChange?.(false);
    } catch (reason) { setError(reason instanceof ZodError ? "Gi stedet et navn på høyst 120 tegn." : reason instanceof Error ? reason.message : "Stedet ble ikke lagret. Prøv igjen."); }
    finally { setPending(false); }
  }
  const current = selection ?? (place?.latitude != null && place.longitude != null ? { latitude: place.latitude, longitude: place.longitude, timeZone: place.timeZone, address: place.geocoding?.address ?? place.name } : null);
  const results = searchState.query === trimmedQuery ? searchState.results : [];
  const searching = trimmedQuery.length >= 3 && !selection && searchState.query !== trimmedQuery;
  return <Dialog open={open} onOpenChange={changeOpen}>{!hideTrigger && <DialogTrigger asChild><Button type="button" variant="outline" size="sm">{place ? <Pencil data-icon="inline-start"/> : <Plus data-icon="inline-start"/>}{place ? "Rediger" : "Legg til sted"}</Button></DialogTrigger>}<DialogContent className="max-h-[90dvh] overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}><DialogHeader><DialogTitle>{place ? "Rediger sted" : "Nytt sted"}</DialogTitle><DialogDescription>Søk etter en adresse eller et stedsnavn. Tidssonen finnes automatisk.</DialogDescription></DialogHeader><form onSubmit={save}><fieldset disabled={pending} className="min-w-0"><FieldGroup>
    <Field><FieldLabel>Søk etter sted</FieldLabel><Command label="Søk etter sted" shouldFilter={false} className="border"><CommandInput autoComplete="off" value={query} onValueChange={(value) => { setQuery(value); setSelection(null); setError(""); }} placeholder="Adresse eller stedsnavn"/><CommandList label="Stedstreff">{!!results.length && !selection && <CommandGroup>{results.map((result) => <CommandItem key={result.featureId} value={result.featureId} onSelect={() => { setSelection(result); if (!name.trim()) setName(result.address.split(",")[0].slice(0, 120)); }}><MapPin/>{result.address}</CommandItem>)}</CommandGroup>}</CommandList></Command>
      {!selection && trimmedQuery.length > 0 && trimmedQuery.length < 3 && <FieldDescription>Skriv minst 3 tegn.</FieldDescription>}
      {searching && <FieldDescription role="status">Søker …</FieldDescription>}
      {!selection && searchState.query === trimmedQuery && trimmedQuery.length >= 3 && !results.length && <FieldDescription role="status">{searchState.error ?? "Ingen treff. Prøv en mer presis adresse."}</FieldDescription>}
      <FieldDescription>Søk via Photon. © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap-bidragsytere</a>.</FieldDescription>
    </Field>
    {current && <div className="stack"><p className="text-sm">{current.address}<span className="subtle block">Tidssone: {current.timeZone}</span></p><MapPreview key={`${current.latitude}:${current.longitude}`} latitude={current.latitude} longitude={current.longitude}/></div>}
    <Field><FieldLabel htmlFor={`${id}-name`}>Navn</FieldLabel><Input id={`${id}-name`} value={name} onChange={(event) => setName(event.target.value)} placeholder="For eksempel Hjem" required maxLength={120}/></Field>
    <Field orientation="horizontal"><Switch id={`${id}-favorite`} checked={favorite} onCheckedChange={setFavorite}/><FieldLabel htmlFor={`${id}-favorite`}>Lagre som favoritt</FieldLabel></Field>
    <Field orientation="horizontal"><Switch id={`${id}-default`} disabled={place?.archived} checked={isDefault} onCheckedChange={setIsDefault}/><FieldLabel htmlFor={`${id}-default`}>Bruk som standardsted</FieldLabel></Field>
    {error && <ErrorState message={error}/>}<Button disabled={pending || (!place && !selection) || (!!query && !selection)} type="submit">{pending ? "Lagrer …" : "Lagre sted"}</Button>
  </FieldGroup></fieldset></form></DialogContent></Dialog>;
}

export function PlaceSettings() {
  const resource = useResource<{ places: Place[] }>("places"); const { refresh } = useSession(); const [pending, setPending] = useState<string | null>(null);
  async function update(place: Place, patch: { archived?: boolean; isDefault?: boolean }) {
    setPending(place.id);
    try { await api(`places/${place.id}`, { method: "PATCH", body: JSON.stringify(patch) }); resource.reload(); refresh(); }
    catch (reason) { toast.error(reason instanceof Error ? reason.message : "Stedet ble ikke endret. Prøv igjen."); }
    finally { setPending(null); }
  }
  return <Panel title="Steder" headingLevel={3} description="Lagre favoritter og velg stedet som foreslås når du registrerer."><div className="stack">
    {resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
    {resource.data?.places.length ? resource.data.places.map((place) => <div className="data-row flex-wrap gap-3" key={place.id}>
      <div><div className="wrap"><MapPin className="size-4"/><strong>{place.name}</strong>{place.archived && <Badge variant="outline">Arkivert</Badge>}{place.isDefault && <Badge variant="secondary">Standardsted</Badge>}</div><p className="subtle">{place.favorite ? "Favoritt" : "Engangssted"} · {place.timeZone}</p></div>
      <div className="wrap">{!place.archived && <Field orientation="horizontal"><Switch id={`default-${place.id}`} aria-label={`Bruk ${place.name} som standardsted`} disabled={pending !== null} checked={place.isDefault ?? false} onCheckedChange={(isDefault) => void update(place, { isDefault })}/><FieldLabel htmlFor={`default-${place.id}`}>Bruk som standardsted</FieldLabel></Field>}<PlaceEditor place={place} onSaved={resource.reload}/><Button type="button" disabled={pending !== null} size="sm" variant="ghost" onClick={() => void update(place, { archived: !place.archived })}>{place.archived ? "Gjenopprett" : "Arkiver"}</Button></div>
    </div>) : resource.data && <EmptyState title="Hvor pleier du å være?">Legg til et sted, så kan du velge det når du registrerer en dag eller natt.</EmptyState>}
    <div><PlaceEditor onSaved={resource.reload}/></div>
  </div></Panel>;
}
