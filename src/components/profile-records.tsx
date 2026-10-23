"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, ErrorState, Panel, Source } from "@/components/common";
import { localDate, formatDate, useResource } from "@/hooks/use-resource";
import { api } from "@/lib/api-client";
import type { ClinicalRecord, HealthEvent, ProfileView } from "@/contracts";

const sourceLabels: Record<string, string> = {
  frequency: "Hyppighet", age: "Alder", height: "Høyde", height_cm: "Høyde (cm)", weight: "Vekt", weight_kg: "Vekt (kg)", gender: "Kjønn", sex: "Kjønn", birth_date: "Fødselsdato", birthday: "Fødselsdato", birth_year: "Fødselsår",
  name: "Navn", title: "Tittel", description: "Beskrivelse", note: "Notat", notes: "Notater", date: "Dato i kilden", start_date: "Startdato i kilden", end_date: "Sluttdato i kilden", time_zone: "Tidssone", value: "Verdi", unit: "Enhet", operator: "Sammenligningstegn",
  dose: "Dose", dose_value: "Doseverdi", dose_unit: "Doseenhet", dosage: "Dosering", medication: "Medisin", medication_name: "Medisinnavn", condition: "Tilstand", symptom: "Symptom", severity: "Styrke", result: "Resultat", reference_range: "Referanseområde", lab_name: "Prøvenavn",
  goal: "Mål", target: "Målverdi", target_value: "Målverdi", target_date: "Måldato i kilden", priority: "Prioritet", status: "Status", category: "Kategori", preference: "Preferanse", preferred: "Foretrukket", likes: "Liker", dislikes: "Liker ikke", activity_level: "Aktivitetsnivå", sleep_goal: "Søvnmål",
  exercise_name: "Øvelse", body_part: "Kroppsdel", session: "Økt", session_focus: "Fokus for økten", session_order: "Rekkefølge i økten", set_count: "Antall sett", rep_min: "Repetisjoner fra", rep_max: "Repetisjoner til", duration_low_min: "Varighet fra (minutter)", duration_high_min: "Varighet til (minutter)", length_meter: "Lengde (meter)", warm_up: "Oppvarming", drop: "Droppsett (kildeverdi)", week: "Uke", day: "Dag", rest: "Hvile", rest_seconds: "Hvile (sekunder)", equipment: "Utstyr", intensity: "Intensitet", exercise_type: "Øvelsestype",
};
const collectionLabels: Record<string, string> = { profile: "Profil", profiles: "Profiler", "4_week_program": "Fireukers treningsprogram", training: "Trening", archive: "Arkiv", preferences: "Preferanser", goals: "Mål", conditions: "Tilstander", regimens: "Rutiner og medisiner", medications: "Medisiner", labs: "Prøvesvar", lab_results: "Prøvesvar" };
function sourceKey(key: string) { return key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[-\s]+/g, "_").toLowerCase(); }
function hiddenSourceKey(key: string) {
  const normalized = sourceKey(key);
  return normalized.startsWith("_") || /(?:^|_)(?:id|ids|uid|uuid|fk|foreign_key|identifier)$/.test(normalized) || /(?:^|_)(?:password|token|secret|api_key)$/.test(normalized) || ["profile", "user", "owner", "created_at", "updated_at", "deleted_at"].includes(normalized);
}
function sourceLabel(key: string) {
  const normalized = sourceKey(key);
  if (sourceLabels[normalized]) return sourceLabels[normalized];
  const humanized = normalized.replace(/_/g, " ");
  return humanized.charAt(0).toLocaleUpperCase("nb") + humanized.slice(1, 100);
}
function sourceValue(value: unknown, budget: { remaining: number }, depth = 0): ReactNode {
  if (budget.remaining-- <= 0) return <span className="subtle">Her vises et utvalg av opplysningene fra importen.</span>;
  if (value === null || value === undefined || value === "") return "Ikke oppgitt";
  if (typeof value === "boolean") return value ? "Ja" : "Nei";
  if (typeof value === "number") return Number.isFinite(value) ? value.toLocaleString("nb-NO", { maximumSignificantDigits: 21 }) : "Ukjent tallverdi";
  if (typeof value === "string") return value.length > 2000 ? `${value.slice(0, 2000)} … (avkortet)` : value;
  if (depth >= 3) return <span className="subtle">Denne opplysningen er for omfattende til å vises her.</span>;
  if (Array.isArray(value)) {
    if (!value.length) return "Ingen opplysninger";
    return <ol className="flex list-inside list-decimal flex-col gap-2">{value.slice(0, 20).map((item, index) => <li key={index}>{sourceValue(item, budget, depth + 1)}</li>)}{value.length > 20 && <li className="subtle">{value.length - 20} flere verdier er utelatt.</li>}</ol>;
  }
  if (typeof value === "object") {
    const fields = Object.entries(value).filter(([key]) => !hiddenSourceKey(key));
    if (!fields.length) return "Ingen øvrige kildeopplysninger";
    return <dl className="flex flex-col gap-2">{fields.slice(0, 60).map(([key, field]) => <div key={key}><dt className="text-sm font-medium">{sourceLabel(key)}</dt><dd className="whitespace-pre-wrap break-words text-sm text-muted-foreground [overflow-wrap:anywhere]">{sourceValue(field, budget, depth + 1)}</dd></div>)}{fields.length > 60 && <div className="subtle">{fields.length - 60} flere felt er utelatt.</div>}</dl>;
  }
  return "Kildeverdien kan ikke vises";
}
function ImportedDetails({ record }: { record: ClinicalRecord }) {
  if (!record.details || !Object.keys(record.details).length) return null;
  const { collection, original, frequency, datesUnconfirmed, dateUnconfirmed, ...other } = record.details;
  const fields = { ...(frequency !== undefined && frequency !== null ? { frequency } : {}), ...other };
  const originalFields = typeof original === "object" && original !== null && !Array.isArray(original) ? Object.fromEntries(Object.entries(original).filter(([key]) => !(frequency !== undefined && frequency !== null && sourceKey(key) === "frequency"))) : original;
  const budget = { remaining: 200 };
  return <details className="mt-3 rounded-md border border-border p-3"><summary className="cursor-pointer text-sm font-medium text-primary">Vis kildeopplysninger</summary><div className="mt-3 flex flex-col gap-4"><p className="subtle">Her ser du opplysningene slik de ble importert. Datoer og enheter vises når de er oppgitt i kilden.</p>{typeof collection === "string" && <p className="subtle">Importert fra: {collectionLabels[sourceKey(collection)] ?? sourceLabel(collection)}</p>}{(datesUnconfirmed === true || dateUnconfirmed === true) && <p className="text-sm">Dato er ikke bekreftet i kilden.</p>}{Object.keys(fields).length > 0 && sourceValue(fields, budget)}{originalFields !== undefined && <div>{sourceValue(originalFields, budget)}</div>}</div></details>;
}

export function ProfileRecords({ profile }: { profile: ProfileView }) { const groups: { code: keyof Pick<ProfileView, "conditions" | "regimens" | "labResults" | "goals" | "preferences" | "archive">; label: string }[] = [{ code: "conditions", label: "Tilstander" }, { code: "regimens", label: "Rutiner og medisiner" }, { code: "labResults", label: "Prøvesvar" }, { code: "goals", label: "Mål" }, { code: "preferences", label: "Preferanser" }, { code: "archive", label: "Arkiv" }]; return <Panel title="Helseprofil og importert historikk" description="Se tidligere registrerte opplysninger om helsen din. Kilden vises ved hver oppføring, også når datoen er ukjent."><Tabs defaultValue="conditions"><TabsList className="h-auto flex-wrap justify-start">{groups.map((group) => <TabsTrigger value={group.code} key={group.code}>{group.label}</TabsTrigger>)}</TabsList>{groups.map((group) => <TabsContent value={group.code} key={group.code}>{profile[group.code].length ? profile[group.code].map((record: ClinicalRecord) => <div className="clinical-row" key={record.id}><div className="row"><strong>{record.name}</strong><Source source={record.source}/></div>{record.value !== undefined && record.value !== null && <p>{record.operator ?? ""} {String(record.value)} {record.unit ?? ""}</p>}<p>{record.date ? formatDate(record.date.slice(0, 10)) : "Dato ukjent"}</p>{record.notes && <p className="whitespace-pre-wrap">{record.notes}</p>}<ImportedDetails record={record}/></div>) : <EmptyState title={`Ingen opplysninger i ${group.label.toLocaleLowerCase("nb")}`}/>}</TabsContent>)}</Tabs></Panel>; }
export function EventSettings() { const events = useResource<{ events: HealthEvent[] }>("events"); const [type, setType] = useState("illness"); const [title, setTitle] = useState(""); const [start, setStart] = useState(localDate()); const [end, setEnd] = useState(""); const [notes, setNotes] = useState(""); const [pending, setPending] = useState(false); const [error, setError] = useState(""); async function save(e: FormEvent) { e.preventDefault(); setPending(true); setError(""); try { await api("events", { method: "POST", body: JSON.stringify({ type, title, startDate: start, endDate: end || null, notes }) }); toast.success("Hendelsen er lagret."); setTitle(""); setNotes(""); events.reload(); } catch (e) { setError(e instanceof Error ? e.message : "Hendelsen ble ikke lagret. Kontroller datoene og prøv igjen."); } finally { setPending(false); } } return <Panel title="Sykdom, skade og hendelser" description="Legg til sykdom, skade eller andre hendelser du vil se i sammenheng med dagsformen."><div className="stack"><form onSubmit={save}><FieldGroup><Field><FieldLabel>Type hendelse</FieldLabel><Select value={type} onValueChange={setType}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="illness">Sykdom</SelectItem><SelectItem value="injury">Skade</SelectItem><SelectItem value="other">Annen hendelse</SelectItem></SelectGroup></SelectContent></Select></Field><Field><FieldLabel htmlFor="event-title">Navn</FieldLabel><Input id="event-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)}/></Field><div className="equal-columns"><Field><FieldLabel htmlFor="event-start">Fra dato</FieldLabel><Input id="event-start" type="date" required max={localDate()} value={start} onChange={(e) => setStart(e.target.value)}/></Field><Field><FieldLabel htmlFor="event-end">Til dato (valgfritt)</FieldLabel><Input id="event-end" type="date" min={start} max={localDate()} value={end} onChange={(e) => setEnd(e.target.value)}/></Field></div><Field><FieldLabel htmlFor="event-notes">Egne notater</FieldLabel><Textarea id="event-notes" maxLength={8000} value={notes} onChange={(e) => setNotes(e.target.value)}/></Field>{error && <ErrorState message={error}/>}<Button disabled={pending} type="submit">{pending ? "Lagrer …" : "Lagre hendelse"}</Button></FieldGroup></form>{events.error && <ErrorState message={events.error} retry={events.reload}/>} {events.data?.events.map((event) => <div className="data-row" key={event.id}><div><strong>{event.title}</strong><p className="subtle">{formatDate(event.startDate, false)} – {event.endDate ? formatDate(event.endDate, false) : "sluttdato ikke oppgitt"}</p><p className="prose-note">{event.notes}</p></div><Source source={event.source}/></div>)}</div></Panel>; }
