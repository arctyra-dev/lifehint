"use client";

import { useId, useState, type FormEvent } from "react";
import { Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import type { ClinicalRecord,LabResultGroup } from "@/contracts";
import { healthRecordInputSchema, type HealthRecordInput } from "@/domain/health-records";
import { editableHealthFact, healthRecordFact, healthRecordFacts, type HealthRecordFactKey } from "@/domain/health-record-facts";
import { clinicalChoiceOptions, regimenFrequencyOptions } from "@/domain/clinical-choice-options";
import { api, RequestError } from "@/lib/api-client";
import {useLabRequest} from '@/hooks/use-lab-request';
import { ErrorState } from "@/components/common";
import { useDraftGuard } from "@/components/navigation-guard";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { HealthSourceHistory, type SourceVersion } from "@/components/health-source-history";
import { ClinicalChoiceSlider } from "@/components/clinical-choice-slider";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { HealthMetadataOptions,HealthMetadataSummary,explicitGoalCategory,explicitPreferenceMetadata,goalOptions,stanceOptions,priorityOptions } from "@/components/health-metadata";

type Kind = HealthRecordInput["kind"];
type Subtype = "medication" | "supplement" | "food" | "training";
export interface HealthRecordVersion { revision: number; knownAt: string; record: ClinicalRecord }
export interface HealthRecordDetail { record: ClinicalRecord; history: HealthRecordVersion[]; pendingImport?: { record: ClinicalRecord } | null }
const categories = [
  { value: "condition", label: "Tilstand, allergi eller begrensning", add: "Legg til tilstand" },
  { value: "medication", label: "Medisin", add: "Legg til medisin" },
  { value: "supplement", label: "Kosttilskudd", add: "Legg til kosttilskudd" },
  { value: "lab", label: "Prøvesvar", add: "Legg til prøvesvar" },
  { value: "goal", label: "Mål", add: "Legg til mål" },
  { value: "food", label: "Matpreferanse", add: "Legg til matpreferanse" },
  { value: "training", label: "Treningspreferanse", add: "Legg til treningspreferanse" },
];
interface Draft { category: string; name: string; notes: string; date: string; value: string; operator: string; unit: string; dose: string; frequency: string; intakeTime: string; severity: string; startedOn: string; stoppedOn: string; confirmedFacts: HealthRecordFactKey[]; needsReview: boolean; reviewedImportConflict: boolean; goalCategory:string;preferenceStance:string;preferencePriority:string;labGroupId:string }
function scalar(value: unknown) { return typeof value === "string" || typeof value === "number" ? String(value) : ""; }
function doseValue(record?: ClinicalRecord) { return Object.hasOwn(record?.details ?? {}, "dose") ? record?.details?.dose : record?.value; }
function category(record: ClinicalRecord) {
  if (record.kind === "regimen") return ["medication", "supplement"].includes(record.subtype ?? "") ? record.subtype! : "";
  if (record.kind === "preference") return ["food", "training"].includes(record.subtype ?? "") ? record.subtype! : "";
  return categories.some(item => item.value === record.kind) ? record.kind : "";
}
function makeDraft(kind: Kind, subtype?: Subtype, record?: ClinicalRecord,initialGroupId?:string): Draft {
  const metadata=record?explicitPreferenceMetadata(record):null;
  return { category: record ? category(record) : subtype ?? kind, name: record?.name ?? "", notes: record?.notes ?? "", date: record?.date?.slice(0, 10) ?? "", value: scalar(record?.value), operator: record?.operator ?? "", unit: record?.unit ?? "", dose: scalar(doseValue(record)), frequency: editableHealthFact(record,"frequency"), intakeTime: editableHealthFact(record,"intakeTime"), severity:editableHealthFact(record,"severity"), startedOn:editableHealthFact(record,"startedOn"),stoppedOn:editableHealthFact(record,"stoppedOn"),confirmedFacts:[],needsReview: record?.needsReview === true || !!record && !category(record), reviewedImportConflict: false,goalCategory:record?explicitGoalCategory(record)??"unknown":"unknown",preferenceStance:metadata?.preferenceStance??"unknown",preferencePriority:metadata?.preferencePriority??"unknown",labGroupId:record?record.labGroupId??'ungrouped':initialGroupId??'ungrouped' };
}

/** Readable typed values for explicit source and concurrency comparisons. */
export function HealthRecordSummary({ record,labGroups=[] }: { record: ClinicalRecord;labGroups?:LabResultGroup[] }) {
  return <div className="flex min-w-0 flex-col gap-2 break-words [overflow-wrap:anywhere]">
    <p className="font-medium">{record.name}</p>
    <p className="subtle">Plassering: {categories.find(item => item.value === category(record))?.label ?? "Uavklart"}</p>
    {record.kind==='lab'&&<p className="subtle">Gruppe: {record.labGroupId?labGroups.find(group=>group.id===record.labGroupId)?.name??'Gruppe ikke tilgjengelig i listen':'Uten gruppe'}</p>}
    <HealthMetadataSummary record={record}/>
    <dl className="flex flex-col gap-2 text-sm">{healthRecordFacts(record).map(fact=><div key={fact.key}><dt>{fact.label}</dt><dd>{fact.value}{fact.unconfirmed?" · ikke bekreftet":""}</dd></div>)}</dl>
    {record.kind!=="condition"&&record.kind!=="regimen"&&<p className="subtle">Dato: {record.date || "ukjent"}</p>}<p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{record.notes || "Ingen notater"}</p>
  </div>;
}
function unchangedScalar(text: string, original: unknown): string | number | null | undefined {
  if (text === scalar(original)) return typeof original === "number" || typeof original === "string" || original === null ? original : undefined;
  return text.trim() ? text : null;
}

export function HealthRecordEditor({ record, kind, subtype, onSaved,disabled=false,labGroups=[],initialGroupId }: { record?: ClinicalRecord; kind: Kind; subtype?: Subtype; onSaved?: () => void;disabled?:boolean;labGroups?:LabResultGroup[];initialGroupId?:string }) {
  const id = useId(); const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(() => makeDraft(kind, subtype, record,initialGroupId));
  const send=useLabRequest();
  const [groups,setGroups]=useState(labGroups);
  const [baseline, setBaseline] = useState(draft); const [current, setCurrent] = useState(record);
  const [loading, setLoading] = useState(false); const [pending, setPending] = useState(false);
  const [error, setError] = useState(""); const [invalid, setInvalid] = useState<string[]>([]);
  const [conflict, setConflict] = useState(false); const [latest, setLatest] = useState<ClinicalRecord | null>(null);
  const [pendingImport, setPendingImport] = useState<ClinicalRecord | null>(null);
  const [history,setHistory]=useState<SourceVersion[]>([]); const [detailFailed,setDetailFailed]=useState(false);
  const dirty = open && JSON.stringify(draft) !== JSON.stringify(baseline);
  useDraftGuard(dirty);
  const isRegimen = ["medication", "supplement"].includes(draft.category);
  const isCondition=draft.category==="condition";
  const isLab = draft.category === "lab";
  const action = record ? `Rediger ${record.name}` : categories.find(item => item.value === (subtype ?? kind))?.add ?? "Legg til opplysning";

  function change(key: keyof Draft, value: string | boolean) { setDraft(previous => ({ ...previous, [key]: value })); setInvalid(previous => previous.filter(field => field !== key)); }
  async function changeOpen(value: boolean, discard = false) {
    if (pending || loading) return;
    if (!value) {
      if (dirty && !discard && !window.confirm("Du har endringer som ikke er lagret. Vil du forkaste dem?")) return;
      setOpen(false); return;
    }
    const initial = makeDraft(kind, subtype, record,initialGroupId); setDraft(initial); setBaseline(initial); setCurrent(record); setGroups(labGroups); setError(""); setInvalid([]); setConflict(false); setLatest(null); setPendingImport(null); setHistory([]); setDetailFailed(false); setOpen(true);
    // Group choices are owned server data, refreshed on every open; switching a
    // record's placement to lab therefore never relies on a stale category list.
    void api<{groups:LabResultGroup[]}>('lab-result-groups').then(result=>{if(Array.isArray(result.groups))setGroups(result.groups);}).catch(()=>{});
    if (record) {
      setLoading(true);
      try {
        const result = await api<HealthRecordDetail>(`health-records/${encodeURIComponent(record.id)}`);
        const loaded = makeDraft(kind, subtype, result.record); setCurrent(result.record); setDraft(loaded); setBaseline(loaded); setPendingImport(result.pendingImport?.record ?? null); setHistory(result.history); setDetailFailed(false);
      } catch (reason) { setError(reason instanceof Error ? reason.message : "Opplysningen kunne ikke hentes. Lukk og prøv igjen."); setCurrent(undefined); setDetailFailed(true); }
      finally { setLoading(false); }
    }
  }
  async function fetchLatest() {
    if (!record) return;
    setLoading(true);
    try { const result = await api<HealthRecordDetail>(`health-records/${encodeURIComponent(record.id)}`); setLatest(result.record); setPendingImport(result.pendingImport?.record ?? null); setHistory(result.history); setDetailFailed(false); setDraft(previous => ({ ...previous, reviewedImportConflict: false })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Nyeste versjon kunne ikke hentes."); }
    finally { setLoading(false); }
  }
  async function save(event: FormEvent) {
    event.preventDefault(); setError(""); setInvalid([]);
    const selected = draft.category;
    const common = { name: draft.name, notes: draft.notes, ...(!isCondition&&!isRegimen?{date:draft.date||null}:{}), needsReview: selected === "archive" || draft.needsReview, ...(pendingImport && draft.reviewedImportConflict ? { reviewedImportConflict: true } : {}) };
    const facts:Partial<Record<HealthRecordFactKey,string|null>>={};
    const relevantFacts:HealthRecordFactKey[]=isRegimen?["frequency","intakeTime","startedOn","stoppedOn"]:isCondition?["severity","frequency","startedOn","stoppedOn"]:[];
    for(const key of relevantFacts)if(draft[key]!==baseline[key]||draft.confirmedFacts.includes(key))facts[key]=draft[key].trim()||null;
    const input = isRegimen ? { ...common, kind: "regimen", subtype: selected, dose: unchangedScalar(draft.dose, doseValue(current)), unit: draft.unit || null, ...facts }
      : isLab ? { ...common, kind: "lab", value: unchangedScalar(draft.value, current?.value), operator: draft.operator || null, unit: draft.unit || null,labGroupId:draft.labGroupId==='ungrouped'?null:draft.labGroupId }
        : ["food", "training"].includes(selected) ? { ...common, kind: "preference", subtype: selected, ...(draft.preferenceStance!==baseline.preferenceStance?{preferenceStance:draft.preferenceStance==="unknown"?null:draft.preferenceStance}:{}),...(draft.preferencePriority!==baseline.preferencePriority?{preferencePriority:draft.preferencePriority==="unknown"?null:draft.preferencePriority}:{}) }
          : selected==="goal"?{...common,kind:"goal",...(draft.goalCategory!==baseline.goalCategory?{goalCategory:draft.goalCategory==="unknown"?null:draft.goalCategory}:{})}:{ ...common, kind: selected,...facts };
    const parsed = healthRecordInputSchema.safeParse(input);
    if (!parsed.success) {
      setInvalid(parsed.error.issues.map(issue => String(issue.path[0])));
      setError(!selected ? "Velg plassering, eller behold opplysningen til gjennomgang." : "Kontroller navn, dato og feltene før du lagrer."); return;
    }
    if((isRegimen||isCondition)&&draft.startedOn&&draft.stoppedOn&&draft.stoppedOn<draft.startedOn){setInvalid(["stoppedOn"]);setError("Sluttdato må være etter eller lik startdato.");return;}
    if (record && (!current?.revision || conflict)) { setError("Hent og gjennomgå nyeste versjon før du lagrer."); return; }
    setPending(true);
    try {
      await send(record ? `health-records/${encodeURIComponent(record.id)}` : "health-records",record ? "PATCH" : "POST",{ ...parsed.data, ...(record ? { expectedRevision: current!.revision } : {}) });
      setBaseline(draft); setOpen(false); toast.success("Opplysningen er lagret."); onSaved?.();
    } catch (reason) {
      if (reason instanceof RequestError && reason.status === 409) { setConflict(true); setLatest(null); setError("Opplysningen er endret i en annen økt. Ditt utkast er beholdt. Hent nyeste versjon og sammenlign før du fortsetter."); }
      else setError(reason instanceof Error ? reason.message : "Opplysningen ble ikke lagret. Utkastet ditt er beholdt.");
    } finally { setPending(false); }
  }

  function textField(key: "name" | "value" | "operator" | "unit" | "dose" | "frequency" | "intakeTime", label: string, maxLength = 200) {
    return <Field data-invalid={invalid.includes(key)}><FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel><Input id={`${id}-${key}`} aria-invalid={invalid.includes(key)} value={draft[key]} onChange={event => change(key, event.target.value)} maxLength={maxLength} required={key === "name"}/></Field>;
  }
  function factField(key:HealthRecordFactKey,label:string,isDate=false){
    const original=current?healthRecordFact(current,key):null;
    const unconfirmed=original?.unconfirmed&&!draft.confirmedFacts.includes(key);
    return <Field data-invalid={invalid.includes(key)}><FieldLabel htmlFor={`${id}-${key}`}>{label}</FieldLabel><Input id={`${id}-${key}`} type={isDate?"date":"text"} aria-invalid={invalid.includes(key)} value={draft[key]} maxLength={isDate?undefined:200} onChange={event=>change(key,event.target.value)}/>{unconfirmed&&<><FieldDescription>Eldre opplysning, ikke bekreftet: {original.value}{isDate?". Fyll inn en bekreftet dato i feltet over.":""}</FieldDescription><div className="flex flex-wrap gap-2">{!isDate&&<Button type="button" variant="outline" size="sm" onClick={()=>setDraft(previous=>({...previous,confirmedFacts:[...previous.confirmedFacts,key]}))}>Bekreft opplysning</Button>}<Button type="button" variant="ghost" size="sm" onClick={()=>setDraft(previous=>({...previous,[key]:"",confirmedFacts:[...previous.confirmedFacts,key]}))}>Fjern {label.toLocaleLowerCase("nb").replace(" (valgfritt)","")}</Button></div></>}</Field>;
  }
  function choiceField(key:"severity"|"frequency",label:string){
    const options=clinicalChoiceOptions(isRegimen?"regimen":"condition",key);
    const original=current?healthRecordFact(current,key):null;
    const unconfirmed=original?.unconfirmed&&!draft.confirmedFacts.includes(key);
    const value=unconfirmed?"":options.some(option=>option.value===draft[key])?draft[key]:"";
    const ordered=isRegimen&&key==="frequency"?[regimenFrequencyOptions[3],regimenFrequencyOptions[1],regimenFrequencyOptions[2]]:options;
    const alternatives=isRegimen&&key==="frequency"?[regimenFrequencyOptions[0],regimenFrequencyOptions[4]]:[];
    return <><ClinicalChoiceSlider label={label} value={value} options={ordered} alternatives={alternatives} severity={key==="severity"} invalid={invalid.includes(key)} legacyValue={unconfirmed?original.value:undefined} disabled={pending||loading} onChange={next=>{
        setDraft(previous=>({...previous,[key]:next,confirmedFacts:[...new Set([...previous.confirmedFacts,key])]}));
        setInvalid(previous=>previous.filter(field=>field!==key));
      }}/>
      {key==="frequency"&&draft.frequency==="Annen hyppighet"&&<FieldDescription>Beskriv eventuell annen hyppighet i notatet.</FieldDescription>}
    </>;
  }
  return <Dialog open={open} onOpenChange={value => { void changeOpen(value); }}><DialogTrigger asChild><Button type="button" variant="outline" size="sm" disabled={disabled} className={record ? "clinical-edit" : undefined} aria-label={action}>{record ? <Pencil data-icon="inline-start"/> : <Plus data-icon="inline-start"/>}{record ? <span className="clinical-edit-label">Rediger</span> : action}</Button></DialogTrigger><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>{record ? "Rediger opplysning" : action}</DialogTitle><DialogDescription>Kontroller opplysningene før du lagrer. La ukjente datoer, verdier og enheter stå tomme.</DialogDescription></DialogHeader>
    <form onSubmit={save}><fieldset disabled={pending || loading} className="min-w-0"><FieldGroup>
      {loading && <p role="status" className="subtle">Henter opplysningen …</p>}
      {record && <Field data-invalid={invalid.includes("kind")}><FieldLabel htmlFor={`${id}-category`}>Plassering</FieldLabel><Select value={draft.category} onValueChange={value => change("category", value)}><SelectTrigger id={`${id}-category`} aria-invalid={invalid.includes("kind")}><SelectValue placeholder="Velg plassering"/></SelectTrigger><SelectContent><SelectGroup>{categories.map(item => <SelectItem value={item.value} key={item.value}>{item.label}</SelectItem>)}</SelectGroup></SelectContent></Select><FieldDescription>Flytt bare det opplysningen faktisk sier. Et prøvesvar er ikke en diagnose.</FieldDescription></Field>}
      {textField("name", "Navn")}
      {draft.category==="goal"&&<HealthMetadataOptions label="Måltype" options={goalOptions} unknownLabel="Ikke kategorisert" value={draft.goalCategory} onChange={value=>change("goalCategory",value)}/>}
      {["food","training"].includes(draft.category)&&<><HealthMetadataOptions label="Holdning" options={stanceOptions} value={draft.preferenceStance} onChange={value=>change("preferenceStance",value)}/><HealthMetadataOptions label="Prioritet" options={priorityOptions} value={draft.preferencePriority} onChange={value=>change("preferencePriority",value)}/><FieldDescription>Holdning og prioritet er separate valg. Uavklart betyr at du ikke har tatt stilling.</FieldDescription></>}
      {isLab && <><Field><FieldLabel htmlFor={`${id}-lab-group`}>Gruppe</FieldLabel><Select value={draft.labGroupId} onValueChange={value=>change('labGroupId',value)}><SelectTrigger id={`${id}-lab-group`} className="w-full"><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="ungrouped">Uten gruppe</SelectItem>{groups.map(group=><SelectItem key={group.id} value={group.id}>{group.name}</SelectItem>)}</SelectGroup></SelectContent></Select><FieldDescription>Velg gruppen selv. Gruppene beskriver ikke en diagnose.</FieldDescription></Field>{textField("value", "Verdi", 1000)}<div className="equal-columns">{textField("operator", "Sammenligningstegn", 30)}{textField("unit", "Enhet")}</div><FieldDescription>Verdi kan være tall eller tekst. Behold tegn som &lt; og &gt; slik de står i svaret.</FieldDescription></>}
      {isCondition&&choiceField("severity","Alvorlighetsgrad")}
      {isRegimen && <><div className="equal-columns">{textField("dose", "Dose", 1000)}{textField("unit", "Enhet")}</div>{factField("intakeTime", "Inntakstid")}<FieldDescription>Beskriv bare det du kjenner til. Ingen dose eller inntakstid fylles inn automatisk.</FieldDescription></>}
      {(isCondition||isRegimen)&&<>{choiceField("frequency","Hyppighet")}<div className="equal-columns">{factField("startedOn","Startdato (valgfritt)",true)}{factField("stoppedOn","Sluttdato (valgfritt)",true)}</div><FieldDescription>Ukjent sluttdato betyr ikke at opplysningen fortsatt gjelder.</FieldDescription></>}
      {!isCondition&&!isRegimen&&<Field data-invalid={invalid.includes("date")}><FieldLabel htmlFor={`${id}-date`}>Dato (valgfritt)</FieldLabel><Input id={`${id}-date`} type="date" value={draft.date} aria-invalid={invalid.includes("date")} onChange={event => change("date", event.target.value)}/><FieldDescription>Tomt felt betyr at datoen er ukjent.</FieldDescription></Field>}
      <Field><FieldLabel htmlFor={`${id}-notes`}>Notat</FieldLabel><Textarea id={`${id}-notes`} maxLength={8000} value={draft.notes} onChange={event => change("notes", event.target.value)}/></Field>
      {record && draft.category !== "archive" && <Field orientation="horizontal"><Checkbox id={`${id}-review`} checked={draft.needsReview} onCheckedChange={value => change("needsReview", value === true)}/><FieldLabel htmlFor={`${id}-review`}>Krever videre gjennomgang</FieldLabel></Field>}
      {record && (loading ? <HealthSourceHistory state="loading"/> : detailFailed || !current ? <HealthSourceHistory state="error"/> : <HealthSourceHistory state="ready" record={current} history={history}/>)}
      {pendingImport && <section aria-label="Forslag fra ny kildeinnlesing" className="flex flex-col gap-4 rounded-md border p-3"><h3 className="font-medium">Forslag fra ny kildeinnlesing</h3><p className="subtle">Kilden har nye opplysninger etter din rettelse. Sammenlign forslaget under med feltene over. En vanlig lagring av notatet avklarer ikke forskjellen.</p><HealthRecordSummary record={pendingImport} labGroups={groups}/><Field orientation="horizontal"><Checkbox id={`${id}-review-import`} checked={draft.reviewedImportConflict} onCheckedChange={value => change("reviewedImportConflict", value === true)}/><FieldLabel htmlFor={`${id}-review-import`}>Jeg har sammenlignet og vil beholde min rettelse</FieldLabel></Field><p className="subtle">Du kan rette feltene før du lagrer. Hvis alt ellers er avklart, kan du også fjerne «Krever videre gjennomgang».</p></section>}
      {draft.category === "archive" && <FieldDescription>Opplysningen beholdes til gjennomgang med kilde og historikk. Ingen ny kategori utledes automatisk.</FieldDescription>}
      {dirty && <p role="status" className="subtle">Endringer er ikke lagret.</p>}
      {error && <ErrorState message={error}/>}
      {conflict && <div className="flex flex-col gap-3"><Button type="button" variant="outline" onClick={() => { void fetchLatest(); }}>Hent nyeste versjon</Button>{latest && <section aria-label="Nyeste lagrede versjon" className="rounded-md border p-3"><h3 className="font-medium">Nyeste lagrede versjon</h3><HealthRecordSummary record={latest} labGroups={groups}/><p className="subtle mt-3">Ditt utkast står fortsatt i feltene over. Kontroller forskjellene og tilpass utkastet før du lagrer.</p><Button type="button" variant="outline" className="mt-3 h-auto whitespace-normal" onClick={() => { setCurrent(latest); setConflict(false); setError(""); }}>Jeg har sammenlignet – fortsett med mitt utkast</Button></section>}</div>}
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={pending || loading || conflict || !!record && !current?.revision}>{pending ? "Lagrer …" : "Lagre opplysning"}</Button><Button type="button" variant="ghost" onClick={() => { void changeOpen(false,true); }}>Avbryt</Button></div>
    </FieldGroup></fieldset></form>
  </DialogContent></Dialog>;
}
