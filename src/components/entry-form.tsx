"use client";

import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { Moon, Sun, Plus, X } from "lucide-react";
import { ZodError } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ErrorState } from "@/components/common";
import { entryInputSchema, type CaptureItem, type CaptureView, type DailyEntry, type DayView, type EntryKind, type FactorLog, type Place, type RegistrationContext, type SleepingArrangement, type SymptomLog } from "@/contracts";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { RegistrationPlaceControl } from "@/components/registration-place-control";
import { RegistrationSleepControl } from "@/components/registration-sleep-control";
import { TextCapture } from "@/components/text-capture";
import { mergeJournalSuggestion, type JournalFields } from "@/domain/journal-draft";
import { FactorPicker } from "@/components/factor-picker";
import { api, RequestError } from "@/lib/api-client";
import { useSession } from "@/components/providers";
import { localDate } from "@/hooks/use-resource";
import {jsonEqual} from "@/lib/json-equal";
import { AutosaveQueue, type AutosaveState } from "@/domain/autosave-queue";
import { initialNightArrangement } from '@/domain/night-default';

const sleepingArrangementLabels: Record<SleepingArrangement, string> = { alone: "Alene", shared_room: "Sammen – delt rom, egen seng", shared_bed: "Sammen – delt seng" };
const arrangementLabel = (value: SleepingArrangement | null | undefined) => value ? sleepingArrangementLabels[value] : "Ikke oppgitt";

type SaveFields = JournalFields & { placeVersionId: string | null; timeZone: string; captureRefs: { captureId: string; itemIds: string[] }[] };
function savedFields(entry: DailyEntry | null, fallback: SaveFields): SaveFields {
  return entry ? { sleepingArrangement: entry.kind === "night" ? entry.sleepingArrangement ?? null : null, energy: entry.energy ?? null, quality: entry.quality ?? null, note: entry.note, factors: entry.factors, symptoms: entry.symptoms, placeId: entry.placeId ?? null, placeVersionId: entry.placeVersionId ?? null, timeZone: entry.timeZone ?? fallback.timeZone, captureRefs: [] } : fallback;
}

export function EntryForm({ day, places, onRefresh, onDirtyChange, onContextChange, onPlacesRefresh, title }: { day: DayView; places: Place[]; title?: string; onRefresh: () => void; onPlacesRefresh?: () => void; onDirtyChange?: (dirty: boolean) => void; onContextChange?: (context: Pick<RegistrationContext, "placeId" | "placeVersionId" | "timeZone"> & { confirmed: boolean }) => void }) {
  const { session } = useSession();
  const id = useId();
  const initialPlace = day.entry ? day.entry.placeId ?? "unknown" : day.registrationContext?.placeId ?? "unknown";
  const [basePlace, setBasePlace] = useState(initialPlace);
  const [baseVersion, setBaseVersion] = useState(day.entry?.placeVersionId ?? day.registrationContext?.placeVersionId ?? null);
  const [baseZone, setBaseZone] = useState(day.entry?.timeZone ?? day.registrationContext?.timeZone ?? session?.profile?.timeZone ?? "Europe/Oslo");
  const incomingContextKey = JSON.stringify(day.registrationContext);
  const [observedContext, setObservedContext] = useState(incomingContextKey);
  const [symptomsOpen, setSymptomsOpen] = useState(false);
  const [textDirty,setTextDirty]=useState(false);
  const [factorDraftDirty,setFactorDraftDirty]=useState(false);
  const [accepted,setAccepted]=useState<{captureId:string;item:CaptureItem}[]>([]);
  const [captureRefresh,setCaptureRefresh]=useState(0);
  const [suggestionConflict,setSuggestionConflict]=useState<{item:CaptureItem;capture:CaptureView}|null>(null);
  const submittedDraft=useRef<JournalFields|null>(null);
  const submittedContext=useRef<string>("");
  const submittedRevision=useRef(0);
  const committedCaptureItems=useRef(new Set<string>());
  const [placeConfirmed, setPlaceConfirmed] = useState(day.registrationContext?.source !== "ambiguous");
  const [entry, setEntry] = useState<DailyEntry | null>(day.entry); const [energy, setEnergy] = useState<number | null>(day.entry?.energy ?? null); const [quality, setQuality] = useState<number | null>(day.entry?.quality ?? null); const [note, setNote] = useState(day.entry?.note ?? ""); const [factors, setFactors] = useState<FactorLog[]>(day.entry?.factors ?? []); const [symptoms, setSymptoms] = useState<SymptomLog[]>(day.entry?.symptoms ?? []); const [place, setPlace] = useState(initialPlace); const [symptomName, setSymptomName] = useState(""); const [pending, setPending] = useState(false); const [error, setError] = useState(""); const [saved, setSaved] = useState(false);
  const [baseSleepingArrangement,setBaseSleepingArrangement]=useState(()=>initialNightArrangement(day,session?.profile?.defaultSleepingArrangement,localDate(day.entry?.timeZone??day.registrationContext?.timeZone??session?.profile?.timeZone??'Europe/Oslo')));
  const [sleepingArrangement, setSleepingArrangement] = useState<SleepingArrangement | null>(baseSleepingArrangement);
  const [observedIncoming, setObservedIncoming] = useState(day.entry);
  const [conflict, setConflict] = useState<{ entry: DailyEntry | null } | null>(null);
  const [comparisonOpen, setComparisonOpen] = useState(false);
  const [noteEdited, setNoteEdited] = useState(false);
  const [autosaveState, setAutosaveState] = useState<AutosaveState>({ busy: false, failed: false, hasWork: false });
  const initialSaveFields: SaveFields = { sleepingArrangement, energy: day.entry?.energy ?? null, quality: day.entry?.quality ?? null, note: day.entry?.note ?? "", factors: day.entry?.factors ?? [], symptoms: day.entry?.symptoms ?? [], placeId: initialPlace === "unknown" ? null : initialPlace, placeVersionId: day.entry?.placeVersionId ?? day.registrationContext?.placeVersionId ?? null, timeZone: day.entry?.timeZone ?? day.registrationContext?.timeZone ?? session?.profile?.timeZone ?? "Europe/Oslo", captureRefs: [] };
  const refreshRef = useRef(onRefresh);
  useLayoutEffect(() => { refreshRef.current = onRefresh; }, [onRefresh]);
  const [autosave] = useState(() => new AutosaveQueue<SaveFields, DailyEntry>({ value: initialSaveFields, revision: day.entry?.revision ?? 0 }, { paused: day.registrationContext?.source === "ambiguous", send: async () => { throw new Error("Lagring er ikke klar ennå."); } }));
  // Callbacks are attached after commit; queue construction never accesses refs.
  useLayoutEffect(() => { autosave.configure({
    onState: setAutosaveState,
    send: async attempt => {
      const input = entryInputSchema.parse({ ...attempt.value, captureRefs: attempt.value.captureRefs.map(ref => ({ ...ref, itemIds: ref.itemIds.filter(itemId => !committedCaptureItems.current.has(itemId)) })).filter(ref => ref.itemIds.length), date: day.date, kind: day.kind, sleepingArrangement: day.kind === "night" ? attempt.value.sleepingArrangement ?? null : null, energy: day.kind === "day" ? attempt.value.energy : null, quality: day.kind === "night" ? attempt.value.quality : null, expectedRevision: attempt.revision, requestId: attempt.requestId, rememberedLater: day.date < localDate(attempt.value.timeZone) });
      const result = await api<DailyEntry>("day", { method: "PUT", body: JSON.stringify(input) });
      return { value: savedFields(result, attempt.value), revision: result.revision, receipt: result };
    },
    onSaved: (result, attempt) => {
      const next = result.receipt;
      setEntry(next); setBasePlace(next.placeId ?? "unknown"); setBaseVersion(next.placeVersionId ?? null); setBaseZone(next.timeZone ?? attempt.value.timeZone);
      const completed = new Set(attempt.value.captureRefs.flatMap(ref => ref.itemIds));
      completed.forEach(itemId => committedCaptureItems.current.add(itemId));
      if (completed.size) { submittedRevision.current = next.revision; setCaptureRefresh(value => value + 1); }
      setAccepted(current => current.filter(value => !completed.has(value.item.id)));
      setSaved(true); setError(""); refreshRef.current();
    },
    onError: reason => {
      setError(reason instanceof ZodError ? "Kontroller registreringen. Energi og søvnkvalitet må være fra 1 til 5, og notatet kan ha opptil 8000 tegn." : reason instanceof Error ? reason.message : "Registreringen ble ikke lagret. Prøv igjen.");
      if (reason instanceof RequestError && reason.status === 409) refreshRef.current();
    },
  }); }, [autosave, day.date, day.kind]);
  useEffect(() => { autosave.setPaused(!placeConfirmed || !!conflict); }, [autosave, placeConfirmed, conflict]);
  useEffect(() => { autosave.activate(); return () => { autosave.dispose(); }; }, [autosave]);
  const dirty = noteEdited || sleepingArrangement !== (entry?entry.sleepingArrangement??null:baseSleepingArrangement) || energy !== (entry?.energy ?? null) || quality !== (entry?.quality ?? null) || note !== (entry?.note ?? "") || place !== basePlace || !jsonEqual(factors,entry?.factors ?? []) || !jsonEqual(symptoms,entry?.symptoms ?? []) || symptomName !== "" || (placeConfirmed && day.registrationContext?.source === "ambiguous" && !entry);
  useLayoutEffect(() => { onDirtyChange?.(dirty || textDirty || factorDraftDirty || autosaveState.hasWork); }, [dirty, textDirty, factorDraftDirty, autosaveState.hasWork, onDirtyChange]);
  const selectedVersion = place === basePlace ? baseVersion : null;
  const selectedZone = place === basePlace ? baseZone : places.find(item => item.id === place)?.timeZone ?? session?.profile?.timeZone ?? "Europe/Oslo";
  useEffect(() => { onContextChange?.({ placeId: place === "unknown" ? null : place, placeVersionId: selectedVersion, timeZone: selectedZone, confirmed: placeConfirmed }); }, [place, selectedVersion, selectedZone, placeConfirmed, onContextChange]);
  function adoptEntry(next: DailyEntry | null, context = day.registrationContext, suggestDefault=false) {
    const arrangement=next?next.sleepingArrangement??null:suggestDefault?initialNightArrangement({...day,entry:null},session?.profile?.defaultSleepingArrangement,localDate(context?.timeZone??baseZone)):null;
    const fallback: SaveFields = { sleepingArrangement: arrangement, energy: null, quality: null, note: "", factors: [], symptoms: [], placeId: context?.placeId ?? null, placeVersionId: context?.placeVersionId ?? null, timeZone: context?.timeZone ?? baseZone, captureRefs: [] };
    autosave.reset({ value: savedFields(next, fallback), revision: next?.revision ?? 0 });
    setAccepted([]);
    setEntry(next);
    setEnergy(next?.energy ?? null);
    setQuality(next?.quality ?? null);
    setBaseSleepingArrangement(day.kind === "night" ? arrangement : null);
    setSleepingArrangement(day.kind === "night" ? arrangement : null);
    setNote(next?.note ?? "");
    setNoteEdited(false);
    setFactors(next?.factors ?? []);
    setSymptoms(next?.symptoms ?? []);
    const nextPlace = next ? next.placeId ?? "unknown" : context?.placeId ?? "unknown";
    setPlace(nextPlace);
    setPlaceConfirmed(context?.source !== "ambiguous" || !!next);
    setBasePlace(nextPlace);
    setBaseVersion(next?.placeVersionId ?? context?.placeVersionId ?? null);
    setBaseZone(next?.timeZone ?? context?.timeZone ?? session?.profile?.timeZone ?? "Europe/Oslo");
    setSymptomName("");
    setSaved(false);
    setError("");
    setConflict(null);
  }
  // Adjust before committing the render: an untouched form follows newly fetched data,
  // while edits retain their original concurrency base until the user reviews the change.
  if ((day.entry !== observedIncoming || incomingContextKey !== observedContext) && !pending && !autosaveState.busy) {
    setObservedContext(incomingContextKey);
    setObservedIncoming(day.entry);
    const isOlder = entry && day.entry?.id === entry.id && day.entry.revision < entry.revision;
    const sameVersion = day.entry?.id === entry?.id && day.entry?.revision === entry?.revision;
    if (!isOlder) {
      if (!dirty && !textDirty && !factorDraftDirty && !autosaveState.hasWork) { const keepReceipt = saved && sameVersion; adoptEntry(day.entry,day.registrationContext,true); if (keepReceipt) setSaved(true); }
      else if (!sameVersion) setConflict({ entry: day.entry });
    }
  }
  function persist(patch: Partial<SaveFields>) { setSaved(false); autosave.enqueue(patch); }
  const kind: EntryKind = day.kind; const rating = kind === "day" ? energy : quality; const changeRating = (value: string) => { const number = value ? Number(value) : null; if (kind === "day") { setEnergy(number); persist({ energy: number }); } else { setQuality(number); persist({ quality: number }); } };
  function fields():JournalFields{return {energy,quality,sleepingArrangement,note,factors,symptoms,placeId:place==="unknown"?null:place};}
  const contextKey=JSON.stringify([day.date,day.kind,place,selectedVersion,selectedZone]);
  function acceptSuggestion(item:CaptureItem,capture:CaptureView,overwrite=false){
    if ((entry?.revision ?? 0) !== submittedRevision.current) { setError("Registreringen er endret siden teksten ble tolket. Tolk teksten på nytt før du bruker forslaget."); return; }
    if(item.date!==day.date||item.kind!==day.kind||submittedContext.current!==contextKey){setError("Dato eller sted er endret siden teksten ble sendt. Tolk teksten på nytt i riktig registrering.");return;}
    const result=mergeJournalSuggestion(fields(),submittedDraft.current??fields(),item,overwrite);
    if(result.conflict){setSuggestionConflict({item,capture});return;}
    setEnergy(result.draft.energy);setQuality(result.draft.quality);setNote(result.draft.note);setFactors(result.draft.factors);setSymptoms(result.draft.symptoms);
    if(result.draft.placeId!==fields().placeId){
      const selected=places.find(p=>p.id===result.draft.placeId&&!p.archived);
      if(!selected){setError("Velg et tilgjengelig sted fra stedbadgen før du tolker teksten på nytt.");return;}
      setPlace(result.draft.placeId??"unknown");setPlaceConfirmed(true);
      submittedContext.current=JSON.stringify([day.date,day.kind,result.draft.placeId,result.draft.placeId===basePlace?baseVersion:null,result.draft.placeId===basePlace?baseZone:selected.timeZone]);
    }
    const nextAccepted=[...accepted.filter(v=>v.item.id!==item.id),{captureId:capture.id,item}];
    setAccepted(nextAccepted);setSuggestionConflict(null);
    const changed: Partial<SaveFields> = {};
    for (const key of ["energy", "quality", "note", "factors", "symptoms", "placeId"] as const) if (!jsonEqual(result.draft[key], fields()[key])) Object.assign(changed, { [key]: result.draft[key] });
    if (result.draft.placeId !== fields().placeId) Object.assign(changed, { placeVersionId: result.draft.placeId === basePlace ? baseVersion : null, timeZone: places.find(p=>p.id===result.draft.placeId)?.timeZone ?? selectedZone });
    persist({ ...changed, captureRefs: captureRefs(nextAccepted, result.draft) });
  }
  function captureRefs(items=accepted,draft=fields()){
    const present=items.filter(({item})=>item.type==="factor"?draft.factors.some(v=>jsonEqual(v,item.value)):item.type==="symptom"?draft.symptoms.some(v=>jsonEqual(v,item.value)):item.type==="note"?draft.note===item.value:item.type==="energy"?(kind==="night"?draft.quality:draft.energy)===item.value:item.type==="place"?draft.placeId===item.value:false);
    return [...new Set(present.map(v=>v.captureId))].map(captureId=>({captureId,itemIds:present.filter(v=>v.captureId===captureId).map(v=>v.item.id)}));
  }
  async function reviewFailedSave() {
    setPending(true);
    try { const latest = await api<DayView>(`day?date=${day.date}&kind=${day.kind}`); setConflict({ entry: latest.entry }); setComparisonOpen(true); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Den lagrede versjonen kunne ikke hentes."); }
    finally { setPending(false); }
  }
  return <fieldset disabled={pending}><FieldGroup><header className="journal-period-heading">{title&&<>{kind==="night"?<Moon aria-hidden="true"/>:<Sun aria-hidden="true"/>}<h2 id={`journal-${kind}-heading`}>{title}</h2></>}<div className="journal-period-controls">{kind==="night"&&<RegistrationSleepControl value={sleepingArrangement} onChange={value=>{setSleepingArrangement(value);persist({sleepingArrangement:value});}}/>}<RegistrationPlaceControl places={places} place={place} confirmed={placeConfirmed} timeZone={selectedZone} date={day.date} kind={kind} stays={day.stays} onChange={value=>{setPlace(value);setPlaceConfirmed(true);persist({placeId:value==="unknown"?null:value,placeVersionId:value===basePlace?baseVersion:null,timeZone:value===basePlace?baseZone:places.find(p=>p.id===value)?.timeZone??baseZone});}} onRefresh={()=>{onPlacesRefresh?.();onRefresh();}}/></div></header><TextCapture date={day.date} kind={kind} onSaved={onRefresh} onDirtyChange={setTextDirty} placeId={place==="unknown"?null:place} placeVersionId={selectedVersion} contextConfirmed={placeConfirmed} expectedRevision={entry?.revision??0} formDirty={dirty || factorDraftDirty || autosaveState.hasWork} saving={autosaveState.hasWork} onSubmit={()=>{submittedDraft.current=fields();submittedContext.current=contextKey;submittedRevision.current=entry?.revision??0;}} onSuggestion={acceptSuggestion} acceptedIds={accepted.map(v=>v.item.id)} refreshToken={captureRefresh}/>{conflict && <Alert><AlertTitle>En nyere versjon er lagret</AlertTitle><AlertDescription>Registreringen er endret et annet sted. Utkastet ditt er fortsatt her. Sammenlign de to før du lagrer.<Button type="button" variant="outline" size="sm" onClick={() => setComparisonOpen(true)}>Sammenlign med lagret versjon</Button></AlertDescription></Alert>}<Field><FieldLabel>{kind === "day" ? "Hvordan var energien?" : "Hvordan opplevde du søvnen?"}</FieldLabel><div className="rating-scale"><ToggleGroup type="single" value={rating?.toString() ?? ""} onValueChange={changeRating} aria-label={kind === "day" ? "Energi fra 1 til 5" : "Søvnkvalitet fra 1 til 5"}>{[1, 2, 3, 4, 5].map((n) => <ToggleGroupItem key={n} value={String(n)} aria-label={`${n} av 5`}>{n}</ToggleGroupItem>)}</ToggleGroup></div><div className="rating-labels"><span>{kind === "day" ? "Lite energi" : "Dårlig"}</span><span>{kind === "day" ? "Mye energi" : "God"}</span></div></Field><Field><FieldLabel htmlFor={`${id}-entry-note`}>Kort notat</FieldLabel><Textarea id={`${id}-entry-note`} value={note} onChange={(e) => { setNote(e.target.value); setNoteEdited(true); setSaved(false); }} onBlur={()=>{if(noteEdited){setNoteEdited(false);persist({note});}}} placeholder="Noe spesielt du vil huske fra denne datoen?" rows={2} maxLength={8000}/></Field><div className="register-options compact-options">
    <section aria-label="Faktorer"><h3 className="section-label">Faktorer</h3><FactorPicker kind={kind} factors={factors} onDraftChange={setFactorDraftDirty} onChange={(value,commit=true) => { setFactors(value); setSaved(false); if(commit)persist({factors:value}); }}/></section>
    <section aria-label="Sykdomssymptomer"><h3 className="section-label">Sykdomssymptomer</h3><div className="factor-list">{symptoms.map((symptom, index) => <Popover key={symptom.code}><PopoverTrigger asChild><Button type="button" size="sm" variant="secondary">{symptom.label}{symptom.severity ? ` · ${symptom.severity}/5` : ""}</Button></PopoverTrigger><PopoverContent className="stack"><strong>{symptom.label}</strong><Select value={symptom.severity?.toString() ?? "unknown"} onValueChange={(value) => { const next=symptoms.map((s,i)=>i===index?{...s,severity:value==="unknown"?null:Number(value)}:s); setSymptoms(next);persist({symptoms:next}); }}><SelectTrigger aria-label={`Styrke for ${symptom.label}`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="unknown">Styrke ikke oppgitt</SelectItem>{[1,2,3,4,5].map(n => <SelectItem value={String(n)} key={n}>{n} av 5</SelectItem>)}</SelectGroup></SelectContent></Select><Button type="button" variant="ghost" onClick={() => { const next=symptoms.filter((_,i)=>i!==index);setSymptoms(next);persist({symptoms:next}); }}><X/>Fjern symptom</Button></PopoverContent></Popover>)}<Dialog open={symptomsOpen} onOpenChange={setSymptomsOpen}><DialogTrigger asChild><Button type="button" size="sm" variant="outline"><Plus/>Sykdomssymptom</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Legg til sykdomssymptom</DialogTitle><DialogDescription>Styrke kan angis etter at symptomet er lagt til.</DialogDescription></DialogHeader><Field><FieldLabel htmlFor={`${id}-symptom`}>Navn på symptom</FieldLabel><Input id={`${id}-symptom`} value={symptomName} maxLength={120} onChange={e => setSymptomName(e.target.value)}/></Field><Button type="button" disabled={!symptomName.trim()} onClick={() => { const next=[...symptoms,{code:`custom_${crypto.randomUUID()}`,label:symptomName.trim(),severity:null}];setSymptoms(next);setSymptomName("");setSymptomsOpen(false);persist({symptoms:next}); }}>Legg til symptom</Button></DialogContent></Dialog></div></section>

  </div><p className="subtle" role="status" aria-live="polite">{autosaveState.busy ? "Lagrer …" : autosaveState.failed || conflict ? "Endringene er ikke lagret." : !placeConfirmed ? "Velg sted før registreringen kan lagres." : autosaveState.hasWork ? "Endringene venter på lagring." : noteEdited ? "Notatet er ikke lagret ennå. Det lagres når du går ut av feltet." : dirty || factorDraftDirty || textDirty ? "Utkastet er ikke lagret ennå." : saved || entry ? "Lagret" : "Ingen endringer å lagre."}</p>{error && <ErrorState message={error}/>} {autosaveState.failed && !conflict && <Button type="button" variant="outline" onClick={()=>autosave.retry()}>Prøv lagring igjen</Button>}{autosaveState.failed && !conflict && <Button type="button" variant="ghost" onClick={reviewFailedSave}>Se lagret versjon</Button>}</FieldGroup><Dialog open={comparisonOpen} onOpenChange={setComparisonOpen}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Sammenlign registreringene</DialogTitle><DialogDescription>Se gjennom utkastet og den lagrede registreringen. Velger du «Last inn lagret versjon», erstatter den det du har skrevet her.</DialogDescription></DialogHeader><div className="stack"><section><h3 className="section-label">Ditt utkast</h3>{kind === "night" && <p className="subtle">Soveforhold: {arrangementLabel(sleepingArrangement)}</p>}<p className="subtle">{kind === "day" ? "Energi" : "Søvnopplevelse"}: {rating ?? "Ikke fylt ut"} / 5</p><p className="whitespace-pre-wrap">{note || "Uten notat"}</p><p className="subtle">{factors.map((f) => `${f.label}: ${f.value === true ? "Ja" : f.value === false ? "Nei" : f.value ?? "Ukjent"}`).join(" · ")}</p><p className="subtle">{symptoms.map((s) => `${s.label} (${s.severity ?? "styrke ikke oppgitt"})`).join(" · ")}</p><p className="subtle">{places.find((p) => p.id === place)?.name ?? "Sted ikke oppgitt"}</p>{symptomName && <p className="subtle">Ikke lagt til ennå: {symptomName}</p>}</section><section><h3 className="section-label">Lagret versjon {conflict?.entry?.revision ?? 0}</h3>{kind === "night" && <p className="subtle">Soveforhold: {arrangementLabel(conflict?.entry?.sleepingArrangement)}</p>}<p className="subtle">{kind === "day" ? "Energi" : "Søvnopplevelse"}: {(kind === "day" ? conflict?.entry?.energy : conflict?.entry?.quality) ?? "Ikke fylt ut"} / 5</p><p className="whitespace-pre-wrap">{conflict?.entry?.note || "Uten notat"}</p><p className="subtle">{conflict?.entry?.factors.map((f) => `${f.label}: ${f.value === true ? "Ja" : f.value === false ? "Nei" : f.value ?? "Ukjent"}`).join(" · ")}</p><p className="subtle">{conflict?.entry?.symptoms.map((s) => `${s.label} (${s.severity ?? "styrke ikke oppgitt"})`).join(" · ")}</p><p className="subtle">{places.find((p) => p.id === conflict?.entry?.placeId)?.name ?? "Sted ikke oppgitt"}</p></section><Button type="button" variant="outline" onClick={() => setComparisonOpen(false)}>Behold utkastet</Button><Button type="button" onClick={() => { if (conflict) adoptEntry(conflict.entry); setComparisonOpen(false); }}>Last inn lagret versjon</Button></div></DialogContent></Dialog><Dialog open={!!suggestionConflict} onOpenChange={open=>{if(!open)setSuggestionConflict(null);}}><DialogContent><DialogHeader><DialogTitle>Kontroller før du erstatter</DialogTitle><DialogDescription>Du har allerede fylt ut dette feltet. Forslaget erstatter den verdien når du bekrefter.</DialogDescription></DialogHeader><p>{suggestionConflict?.item.label}</p><p className="whitespace-pre-wrap">{suggestionConflict?.item.type==="note"?String(suggestionConflict.item.value):JSON.stringify(suggestionConflict?.item.value)}</p><Button type="button" variant="outline" onClick={()=>setSuggestionConflict(null)}>Behold mitt utkast</Button><Button type="button" onClick={()=>{if(suggestionConflict)acceptSuggestion(suggestionConflict.item,suggestionConflict.capture,true);}}>Bruk forslaget</Button></DialogContent></Dialog></fieldset>;
}
