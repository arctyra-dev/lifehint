"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ChevronDown, Pencil, Plus, X } from "lucide-react";
import { Collapsible } from "radix-ui";
import { toast } from "sonner";
import type { FactorDefinition, HealthEvent, SymptomLog } from "@/contracts";
import { healthEventInputSchema, healthEventPatchSchema } from "@/domain/health-events";
import { groupHealthEvents } from "@/domain/health-event-groups";
import { api, RequestError } from "@/lib/api-client";
import { formatDate, localDate, useResource } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";
import { useDraftGuard } from "@/components/navigation-guard";
import { ErrorState, EmptyState, Loading, Panel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogTrigger } from "@/components/ui/dialog";
import { FactorPicker } from "@/components/factor-picker";
import { eventTypeLabels, HealthEventCard } from "@/components/health-event-card";
import { ClinicalChoiceSlider } from "@/components/clinical-choice-slider";
import styles from "./health-events.module.css";

interface Definition { code: string; label: string }
interface EventList { events: HealthEvent[]; symptomDefinitions?: Definition[] }
type Draft = Pick<HealthEvent, "type" | "title" | "startDate" | "notes"> & { endDate: string; symptoms: SymptomLog[]; factors: NonNullable<HealthEvent["factors"]>; actions: NonNullable<HealthEvent["actions"]> };
const eventFactors: FactorDefinition[] = [
  { code: "illness_contact", label: "Kontakt med syke", group: "Hendelse", periods: [] },
  { code: "unusual_load", label: "Uvanlig belastning", group: "Hendelse", periods: [] },
];
function makeDraft(event: HealthEvent | undefined, today: string): Draft { return { type: event?.type ?? "illness", title: event?.title ?? "", startDate: event?.startDate ?? today, endDate: event?.endDate ?? "", notes: event?.notes ?? "", symptoms: event?.symptoms ?? [], factors: event?.factors ?? [], actions: event?.actions ?? [] }; }
const normalize = (value: string) => value.trim().toLocaleLowerCase("nb").normalize("NFKC");
const symptomStrengthOptions = [1,2,3,4,5].map(value=>({value:String(value),label:`${value} av 5`}));

function EventEditor({ event, definitions, onSaved }: { event?: HealthEvent; definitions: Definition[]; onSaved: () => void }) {
  const { session } = useSession();
  const today = localDate(session?.profile?.timeZone);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => makeDraft(event, today));
  const [baseline, setBaseline] = useState(draft);
  const [revision, setRevision] = useState(event?.revision ?? 1);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState<Record<string, unknown> | null>(null);
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<HealthEvent | null>(null);
  const [symptomSearch, setSymptomSearch] = useState("");
  const [symptomPicker, setSymptomPicker] = useState(false);
  const [factorDirty, setFactorDirty] = useState(false);
  const submitting = useRef(false);
  const dirty = open && (JSON.stringify(draft) !== JSON.stringify(baseline) || !!retry || factorDirty);
  useDraftGuard(dirty);
  function changeOpen(value: boolean, discard = false) {
    if (pending || retry) return;
    if (!value && dirty && !discard && !window.confirm("Vil du forkaste endringene i hendelsen?")) return;
    if (value) { const initial = makeDraft(event, today); setDraft(initial); setBaseline(initial); setRevision(event?.revision ?? 1); setError(""); setConflict(false); setLatest(null); setSymptomPicker(false); setSymptomSearch(""); setFactorDirty(false); }
    setOpen(value);
  }
  function addSymptom(definition: Definition) {
    setDraft(current => current.symptoms.some(item => item.code === definition.code || normalize(item.label) === normalize(definition.label)) ? current : { ...current, symptoms: [...current.symptoms, { ...definition, severity: null }] });
    setSymptomSearch(""); setSymptomPicker(false);
  }
  async function send(payload: Record<string, unknown>) {
    if (submitting.current) return;
    submitting.current = true; setPending(true); setError("");
    try {
      await api<HealthEvent>(event ? `events/${encodeURIComponent(event.id)}` : "events", { method: event ? "PATCH" : "POST", body: JSON.stringify(payload) });
      setRetry(null); setOpen(false); toast.success("Hendelsen er lagret."); onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Hendelsen kunne ikke lagres.");
      if (reason instanceof RequestError && reason.status === 409) { setConflict(true); setRetry(null); }
      else if (!(reason instanceof RequestError) || reason.status >= 500 || reason.status === 408) setRetry(payload);
      else setRetry(null);
    } finally { submitting.current = false; setPending(false); }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (pending || retry || conflict || factorDirty) return;
    if (event && JSON.stringify(draft) === JSON.stringify(baseline)) { setOpen(false); return; }
    const payload = { ...draft, endDate: draft.endDate || null, requestId: crypto.randomUUID(), ...(event ? { expectedRevision: revision } : {}) };
    const parsed = (event ? healthEventPatchSchema : healthEventInputSchema).safeParse(payload);
    if (!parsed.success) { setError(parsed.error.issues[0]?.message ?? "Kontroller feltene."); return; }
    await send(parsed.data);
  }
  async function compare() {
    setPending(true);
    try { const result = await api<EventList>("events"); const current = result.events.find(item => item.id === event?.id); if (!current) throw new Error("Hendelsen finnes ikke lenger."); setLatest(current); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Kunne ikke hente hendelsen."); }
    finally { setPending(false); }
  }
  return <Dialog open={open} onOpenChange={changeOpen}><DialogTrigger asChild><Button type="button" variant="outline" size="sm" aria-label={event ? "Rediger hendelse" : "Legg til hendelse"}>{event ? <Pencil/> : <Plus/>}{event ? "Rediger" : "Legg til hendelse"}</Button></DialogTrigger><DialogContent className={styles.editor}><DialogHeader><DialogTitle>{event ? "Rediger hendelse" : "Legg til hendelse"}</DialogTitle><DialogDescription>Beskriv hendelsen og det du gjorde. Ukjent styrke og ukjente datoer skal ikke gjettes.</DialogDescription></DialogHeader>
    <form onSubmit={save}><fieldset disabled={pending || !!retry}><FieldGroup>
      <Field><FieldLabel htmlFor={`${id}-type`}>Type hendelse</FieldLabel><Select value={draft.type} onValueChange={value => setDraft(current => ({ ...current, type: value as Draft["type"] }))}><SelectTrigger id={`${id}-type`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="illness">Sykdom</SelectItem><SelectItem value="injury">Skade</SelectItem><SelectItem value="other">Annen hendelse</SelectItem></SelectGroup></SelectContent></Select></Field>
      <Field><FieldLabel htmlFor={`${id}-title`}>Tittel</FieldLabel><Input id={`${id}-title`} required maxLength={200} value={draft.title} onChange={e => setDraft(current => ({ ...current, title: e.target.value }))}/></Field>
      <div className="equal-columns"><Field><FieldLabel htmlFor={`${id}-start`}>Fra dato</FieldLabel><Input id={`${id}-start`} type="date" required max={today} value={draft.startDate} onChange={e => setDraft(current => ({ ...current, startDate: e.target.value }))}/></Field><Field><FieldLabel htmlFor={`${id}-end`}>Til dato (valgfritt)</FieldLabel><Input id={`${id}-end`} type="date" min={draft.startDate} max={today} value={draft.endDate} onChange={e => setDraft(current => ({ ...current, endDate: e.target.value }))}/></Field></div>
      <Field><FieldLabel htmlFor={`${id}-notes`}>Beskrivelse</FieldLabel><Textarea id={`${id}-notes`} maxLength={8000} value={draft.notes} onChange={e => setDraft(current => ({ ...current, notes: e.target.value }))}/></Field>
      <section className={styles.editorSection} aria-label="Symptomer"><h4>Symptomer</h4>{draft.symptoms.map(symptom => <div className={styles.editorItem} key={symptom.code}><div className="flex items-center justify-between gap-2"><strong className="text-sm break-words">{symptom.label}</strong><Button type="button" size="icon-sm" variant="ghost" aria-label={`Fjern ${symptom.label}`} onClick={() => setDraft(current => ({ ...current, symptoms: current.symptoms.filter(item => item.code !== symptom.code) }))}><X/></Button></div><ClinicalChoiceSlider label={`Styrke for ${symptom.label}`} value={symptom.severity ? String(symptom.severity) : ""} options={symptomStrengthOptions} disabled={pending || !!retry} onChange={value => setDraft(current => ({ ...current, symptoms: current.symptoms.map(item => item.code === symptom.code ? { ...item, severity: value ? Number(value) : null } : item) }))}/></div>)}
        <Button className="justify-self-start" type="button" size="sm" variant="outline" onClick={() => setSymptomPicker(value => !value)} aria-expanded={symptomPicker}><Plus/>Symptom</Button>
        {symptomPicker && <div className="stack"><Input aria-label="Søk etter symptom" value={symptomSearch} maxLength={120} onChange={e => setSymptomSearch(e.target.value)}/><div className={styles.catalog}>{definitions.filter(item => normalize(item.label).includes(normalize(symptomSearch)) && !draft.symptoms.some(selected => selected.code === item.code || normalize(selected.label) === normalize(item.label))).map(item => <Button type="button" variant="ghost" key={item.code} onClick={() => addSymptom(item)}>{item.label}</Button>)}{symptomSearch.trim() && ![...definitions, ...draft.symptoms].some(item => normalize(item.label) === normalize(symptomSearch)) && <Button type="button" variant="secondary" onClick={() => addSymptom({ code: `custom_${crypto.randomUUID()}`, label: symptomSearch.trim() })}>Legg til «{symptomSearch.trim()}»</Button>}</div></div>}
      </section>
      <section className={styles.editorSection} aria-label="Faktorer"><h4>Faktorer</h4><FactorPicker factors={draft.factors} definitions={eventFactors} onDraftChange={setFactorDirty} onChange={factors => setDraft(current => ({ ...current, factors }))}/></section>
      <section className={styles.editorSection} aria-label="Dette gjorde jeg"><h4>Dette gjorde jeg</h4>{draft.actions.map((action, index) => <div className={styles.editorItem} key={action.id}><Input aria-label={`Navn på tiltak ${index + 1}`} maxLength={200} placeholder="Tiltak" value={action.title} onChange={e => setDraft(current => ({ ...current, actions: current.actions.map(item => item.id === action.id ? { ...item, title: e.target.value } : item) }))}/><Textarea aria-label={`Detaljer for tiltak ${index + 1}`} maxLength={2000} placeholder="Det du gjorde, med valgfrie detaljer" value={action.details} onChange={e => setDraft(current => ({ ...current, actions: current.actions.map(item => item.id === action.id ? { ...item, details: e.target.value } : item) }))}/><Button type="button" variant="ghost" size="sm" onClick={() => setDraft(current => ({ ...current, actions: current.actions.filter(item => item.id !== action.id) }))}>Fjern tiltak {index + 1}</Button></div>)}<Button className="justify-self-start" type="button" size="sm" variant="outline" onClick={() => setDraft(current => ({ ...current, actions: [...current.actions, { id: crypto.randomUUID(), title: "", details: "" }] }))}><Plus/>Tiltak</Button></section>
      {error && <ErrorState message={error}/>}
      {conflict && <div className="stack" role="alert"><p>Hendelsen er endret et annet sted. Utkastet ditt er beholdt.</p><Button type="button" variant="outline" onClick={compare}>Hent lagret hendelse</Button>{latest && <><HealthEventCard event={latest}/><Button type="button" variant="outline" onClick={() => { setRevision(latest.revision ?? 1); setConflict(false); setLatest(null); setError(""); }}>Jeg har sammenlignet – fortsett med mitt utkast</Button></>}</div>}
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending || conflict || factorDirty}>{pending ? "Lagrer …" : "Lagre hendelse"}</Button><Button type="button" variant="ghost" onClick={() => changeOpen(false,true)}>Avbryt</Button></div>
    </FieldGroup></fieldset></form>
    {retry && <div className="stack" role="alert"><p>Lagringssvaret kom ikke frem. Prøv samme lagring igjen for å avklare utfallet.</p><Button type="button" disabled={pending} onClick={() => { void send(retry); }}>Prøv samme lagring igjen</Button></div>}
  </DialogContent></Dialog>;
}
export function HealthEvents() {
  const resource = useResource<EventList>("events");
  const { reload } = resource;
  useEffect(() => {
    window.addEventListener("lifehint:agent-health-changed", reload);
    return () => window.removeEventListener("lifehint:agent-health-changed", reload);
  }, [reload]);
  const definitions = resource.data?.symptomDefinitions ?? [];
  const { session } = useSession();
  const { latest, groups } = groupHealthEvents(resource.data?.events ?? [], localDate(session?.profile?.timeZone));
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [openEvents, setOpenEvents] = useState<Record<string, boolean>>({});
  const card = (event: HealthEvent) => <HealthEventCard event={event}><EventEditor event={event} definitions={definitions} onSaved={resource.reload}/></HealthEventCard>;
  return <Panel title="Sykdom, skade og hendelser" description="Hendelser, symptomer og det du gjorde, samlet i en oversikt."><div className="stack"><div><EventEditor definitions={definitions} onSaved={resource.reload}/></div>{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}<div className="grid min-w-0 gap-4">
    {latest && <div key={latest.id}>{card(latest)}</div>}
    {groups.map(group => <Collapsible.Root key={group.key} open={openGroups[group.key] ?? false} onOpenChange={open => setOpenGroups(current => ({ ...current, [group.key]: open }))} className={styles.group}>
      <h3><Collapsible.Trigger asChild><Button type="button" variant="ghost" className={styles.groupTrigger}><ChevronDown aria-hidden="true" className={styles.chevron}/><span>{group.label}</span><span className={styles.count}>{group.events.length}</span></Button></Collapsible.Trigger></h3>
      <Collapsible.Content className={styles.groupContent}>
        {group.events.map(event => <Collapsible.Root key={event.id} open={openEvents[event.id] ?? false} onOpenChange={open => setOpenEvents(current => ({ ...current, [event.id]: open }))} className={styles.eventRow}>
          <Collapsible.Trigger asChild><Button type="button" variant="ghost" className={styles.eventTrigger} aria-label={`Vis hendelse: ${event.title}`}><ChevronDown aria-hidden="true" className={styles.chevron}/><span className={styles.rowType}>{eventTypeLabels[event.type]}</span><span className={styles.rowTitle}>{event.title}</span><span className={styles.rowDate}><time dateTime={event.startDate}>{formatDate(event.startDate, false)}</time>{event.endDate && <> – <time dateTime={event.endDate}>{formatDate(event.endDate, false)}</time></>}</span></Button></Collapsible.Trigger>
          <Collapsible.Content className={styles.eventContent}>{card(event)}</Collapsible.Content>
        </Collapsible.Root>)}
      </Collapsible.Content>
    </Collapsible.Root>)}
    {resource.data && !resource.data.events.length && <EmptyState title="Ingen hendelser ennå">Legg til en hendelse når du ønsker å huske et sykdomsforløp, en skade eller noe annet.</EmptyState>}
  </div></div></Panel>;
}
