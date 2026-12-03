"use client";

import Link from "next/link";
import { useEffect, useLayoutEffect, useId, useRef, useState } from "react";
import { Trash2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ErrorState } from "@/components/common";
import { useSession } from "@/components/providers";
import { api } from "@/lib/api-client";
import type { CaptureItem, CaptureView, EntryKind, Place } from "@/contracts";
import { useResource } from "@/hooks/use-resource";

const statusLabel = { queued: "Venter på behandling", transcribing: "Gjør tale til tekst", extracting: "Tolker opplysningene", needs_clarification: "Trenger avklaring", saved: "Behandlet", failed: "Behandling feilet", undone: "Angret" };
function Clarification({ item, ordinal, onChange, disabled = false }: { item: CaptureItem; ordinal: number; onChange: (item: CaptureItem) => void; disabled?: boolean }) {
  const id = useId();
  const places = useResource<{ places: Place[] }>(item.type === "place" ? "places" : null);
  const object = typeof item.value === "object" && item.value !== null ? item.value as Record<string, unknown> : {};
  function changeValue(value: unknown) { onChange({ ...item, value }); }
  const factorValue = object.value;
  const context = item.label.trim() ? `${item.label.trim()}, forslag ${ordinal}` : `forslag ${ordinal}`;
  return <fieldset disabled={disabled}><FieldGroup><Field><FieldLabel htmlFor={`label-${item.id}`}>Opplysning</FieldLabel><Input id={`label-${item.id}`} value={item.label} onChange={(e) => onChange({ ...item, label: e.target.value, value: item.type === "factor" || item.type === "symptom" ? { ...object, label: e.target.value } : item.value })}/></Field><div className="equal-columns"><Field><FieldLabel htmlFor={`date-${item.id}`}>Gjelder dato</FieldLabel><Input id={`date-${item.id}`} type="date" value={item.date ?? ""} onChange={(e) => onChange({ ...item, date: e.target.value || null })}/></Field><Field><FieldLabel htmlFor={`${id}-kind`}>Dag eller natt til<span className="sr-only"> for {context}</span></FieldLabel><Select value={item.kind ?? "unknown"} onValueChange={(value) => onChange({ ...item, kind: value === "unknown" ? null : value as EntryKind })}><SelectTrigger id={`${id}-kind`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="unknown">Uavklart</SelectItem><SelectItem value="day">Dag</SelectItem><SelectItem value="night">Natt til</SelectItem></SelectGroup></SelectContent></Select></Field></div>{item.type === "note" && <Field><FieldLabel htmlFor={`value-${item.id}`}>Notat</FieldLabel><Textarea id={`value-${item.id}`} value={typeof item.value === "string" ? item.value : ""} onChange={(e) => changeValue(e.target.value)}/></Field>}{item.type === "energy" && <Field><FieldLabel htmlFor={`${id}-energy`}>Energi<span className="sr-only"> for {context}</span></FieldLabel><Select value={typeof item.value === "number" ? String(item.value) : "unknown"} onValueChange={(value) => changeValue(value === "unknown" ? null : Number(value))}><SelectTrigger id={`${id}-energy`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="unknown">Ikke oppgitt</SelectItem>{[1,2,3,4,5].map((n) => <SelectItem key={n} value={String(n)}>{n} av 5</SelectItem>)}</SelectGroup></SelectContent></Select></Field>}{item.type === "factor" && <><Field><FieldLabel htmlFor={`${id}-factor`}>Verdi<span className="sr-only"> for {context}</span></FieldLabel><Select value={typeof factorValue === "boolean" ? String(factorValue) : factorValue === null || factorValue === undefined ? "unknown" : "specific"} onValueChange={(value) => changeValue({ ...object, value: value === "true" ? true : value === "false" ? false : value === "unknown" ? null : "" })}><SelectTrigger id={`${id}-factor`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="true">Ja</SelectItem><SelectItem value="false">Nei</SelectItem><SelectItem value="unknown">Ukjent</SelectItem><SelectItem value="specific">Oppgi verdi</SelectItem></SelectGroup></SelectContent></Select></Field>{factorValue !== null && factorValue !== undefined && typeof factorValue !== "boolean" && <Field><FieldLabel htmlFor={`factor-value-${item.id}`}>Mengde eller detalj</FieldLabel><Input id={`factor-value-${item.id}`} value={String(factorValue)} onChange={(e) => changeValue({ ...object, value: typeof factorValue === "number" && e.target.value !== "" ? Number(e.target.value) : e.target.value })}/></Field>}</>}{item.type === "symptom" && <Field><FieldLabel htmlFor={`${id}-severity`}>Symptomstyrke<span className="sr-only"> for {context}</span></FieldLabel><Select value={typeof object.severity === "number" ? String(object.severity) : "unknown"} onValueChange={(value) => changeValue({ ...object, severity: value === "unknown" ? null : Number(value) })}><SelectTrigger id={`${id}-severity`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="unknown">Styrke ikke oppgitt</SelectItem>{[1,2,3,4,5].map((n) => <SelectItem value={String(n)} key={n}>{n} av 5</SelectItem>)}</SelectGroup></SelectContent></Select></Field>}{item.type === "place" && <Field><FieldLabel htmlFor={`${id}-place`}>Bekreft sted<span className="sr-only"> for {context}</span></FieldLabel><Select value={typeof item.value === "string" ? item.value : "unknown"} onValueChange={(value) => changeValue(value === "unknown" ? null : value)}><SelectTrigger id={`${id}-place`}><SelectValue placeholder="Velg sted"/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="unknown">Ikke avklart</SelectItem>{places.data?.places.filter((p) => !p.archived).map((place) => <SelectItem value={place.id} key={place.id}>{place.name}</SelectItem>)}</SelectGroup></SelectContent></Select>{places.error && <ErrorState message={places.error} retry={places.reload}/>}</Field>}{item.type === "medical" && <Alert><AlertTitle>Kontroller helseopplysningen</AlertTitle><AlertDescription>Denne opplysningen må du kontrollere selv før den registreres. Se <Link href="/health" className="underline">helseopplysningene dine</Link> og kontroller opplysningene før eventuell manuell registrering.</AlertDescription></Alert>}<Select value={item.status} onValueChange={(value) => onChange({ ...item, status: value as CaptureItem["status"] })}><SelectTrigger aria-label={`Handling for ${context}`}><SelectValue/></SelectTrigger><SelectContent><SelectGroup><SelectItem value="draft">Behold som utkast</SelectItem>{item.type !== "medical" && <SelectItem value="saved">Bekreftet · lagre opplysningen</SelectItem>}<SelectItem value="dismissed">Utelat opplysningen</SelectItem></SelectGroup></SelectContent></Select></FieldGroup></fieldset>;
}
export function TextCapture({ date, kind, onSaved, onDirtyChange, placeId, placeVersionId, contextConfirmed = true, onSuggestion, onSubmit, expectedRevision, formDirty=false, saving=false, acceptedIds=[], refreshToken=0 }: { date: string; kind: EntryKind; onSaved: () => void; onDirtyChange?: (dirty: boolean) => void; placeId?: string | null; placeVersionId?: string | null; contextConfirmed?: boolean; onSuggestion?:(item:CaptureItem,capture:CaptureView)=>void; onSubmit?:()=>void; expectedRevision?:number; formDirty?:boolean; saving?:boolean; acceptedIds?:string[]; refreshToken?:number }) {
  const id = useId();
  const { session } = useSession(); const [text, setText] = useState(""); const [error, setError] = useState(""); const [capture, setCapture] = useState<CaptureView | null>(null); const [drafts, setDrafts] = useState<CaptureItem[]>([]); const [pending, setPending] = useState(false);
  const [submittedText, setSubmittedText] = useState("");
  const mounted = useRef(true);
  const activeCaptureId = useRef<string | null>(null);
  const suggestionRef = useRef(onSuggestion);
  useLayoutEffect(() => { suggestionRef.current = onSuggestion; }, [onSuggestion]);
  const dirty = text !== submittedText || drafts.some(item=>item.status==="draft") || pending;
  useLayoutEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);
  const available = !!session?.capabilities.openai && !!session.profile?.aiConsent && !session.profile.isDemo;
  const auto = !!session?.profile?.autoLog;
  useEffect(() => {
    if (!refreshToken || !capture?.id) return;
    const controller = new AbortController();
    void api<CaptureView>(`captures/${capture.id}`, { signal: controller.signal }).then(next => {
      if (controller.signal.aborted || activeCaptureId.current !== next.id) return;
      setCapture(current => current?.id === next.id ? next : current);
      // Receipt refresh removes saved items, retaining edits to other drafts.
      setDrafts(current => next.items.filter(item => item.status === "draft").map(item => current.find(local => local.id === item.id) ?? item));
    }).catch(() => {});
    return () => controller.abort();
  }, [refreshToken, capture?.id]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (!capture || !["queued", "transcribing", "extracting"].includes(capture.status)) return;
    const controller = new AbortController();
    const timer = setInterval(() => { api<CaptureView>(`captures/${capture.id}`, { signal: controller.signal }).then((next) => { if (controller.signal.aborted || activeCaptureId.current !== next.id) return; setCapture(current => current?.id === next.id ? next : current); setDrafts(current => next.items.filter(item => item.status === "draft").map(item => current.find(local => local.id === item.id) ?? item)); if (next.status === "saved" || next.status === "needs_clarification") onSaved(); }).catch((e: unknown) => { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Kunne ikke hente status."); }); }, 1800);
    return () => { clearInterval(timer); controller.abort(); };
  }, [capture, onSaved]);
  async function upload(body: string) { setPending(true); setError(""); try { const result = await api<CaptureView>("captures", { method: "POST", body }); if (!mounted.current) return; setSubmittedText(text); activeCaptureId.current=result.id; setCapture(result); setDrafts(result.items.filter((item) => item.status === "draft")); if (result.items.some((item) => item.status === "saved")) onSaved(); } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Teksten kunne ikke behandles. Prøv igjen."); } finally { if (mounted.current) setPending(false); } }
  async function resolve() { if (!capture) return; setPending(true); try { const result = await api<CaptureView>(`captures/${capture.id}/resolve`, { method: "POST", body: JSON.stringify({ items: drafts, requestId: crypto.randomUUID() }) }); setCapture(result); setDrafts(result.items.filter((i) => i.status === "draft")); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Avklaringen kunne ikke lagres."); } finally { setPending(false); } }
  async function undo() { if (!capture) return; setPending(true); try { setCapture(await api<CaptureView>(`captures/${capture.id}/undo`, { method: "POST", body: JSON.stringify({ requestId: crypto.randomUUID() }) })); onSaved(); } catch (e) { setError(e instanceof Error ? e.message : "Kunne ikke angre."); } finally { setPending(false); } }
  async function deleteCapture() { if (!capture) return; setPending(true); try { await api(`captures/${capture.id}`, { method: "DELETE" }); activeCaptureId.current=null; setCapture(null); setDrafts([]); setText(""); setSubmittedText(""); } catch (e) { setError(e instanceof Error ? e.message : "Kunne ikke slette teksten. Prøv igjen."); } finally { setPending(false); } }
  async function acceptSuggestion(item:CaptureItem) {
    if(!capture||!onSuggestion)return;
    setPending(true);setError("");
    try {
      const items=drafts.map(i=>({...i,status:"draft" as const}));
      const result=await api<CaptureView>(`captures/${capture.id}/resolve`,{method:"POST",body:JSON.stringify({items,requestId:crypto.randomUUID()})});
      if (!mounted.current || activeCaptureId.current !== result.id) return;
      setCapture(result);setDrafts(current=>result.items.filter(i=>i.status==="draft").map(item=>current.find(local=>local.id===item.id)??item));
      suggestionRef.current?.({...item,status:"draft"},result);
    }catch(e){setError(e instanceof Error?e.message:"Forslaget kunne ikke brukes.");}finally{setPending(false);}
  }
  if(!available)return null;
  return <div className="stack journal-description">
    <Field><FieldLabel htmlFor={`${id}-capture-text`}>{kind==="night"?"Beskriv natten":"Beskriv dagen"}</FieldLabel>
      <Textarea id={`${id}-capture-text`} placeholder={kind==="night"?"Fortell om søvnen og det som skjedde i natt …":"Fortell om dagen, formen og det du gjorde …"} value={text} onChange={e=>setText(e.target.value)} maxLength={8000} rows={3}/>
    </Field>
    <div className="wrap"><Button type="button" variant="outline" disabled={saving||!contextConfirmed||pending||!text.trim()||(auto&&formDirty)} onClick={()=>{onSubmit?.();void upload(JSON.stringify({text,date,kind,placeId,placeVersionId,mode:auto?"auto":"draft",expectedRevision,requestId:crypto.randomUUID()}));}}>{pending?"Tolker …":auto?"Tolk og registrer":"Fyll ut med KI"}</Button><span className="subtle">{auto?"Tydelige opplysninger lagres med kvittering og angre.":"Kontroller forslagene før du lagrer."}</span></div>
    {auto&&formDirty&&<p className="subtle" role="status">Lagre endringene i skjemaet før automatisk registrering.</p>}
    {!contextConfirmed&&<p className="subtle" role="status">Velg eller bekreft sted før teksten tolkes.</p>}
    {error&&<ErrorState message={error}/>}
    {capture&&<section className="stack" aria-live="polite"><div className="wrap"><h3 className="section-label">Forslag fra beskrivelsen</h3><Badge variant="secondary">{statusLabel[capture.status]}</Badge></div>
      {capture.error&&<ErrorState message={capture.error}/>}
      {capture.items.filter(i=>i.status==="saved").map(item=><div className="receipt-item" key={item.id}><strong>{item.label}</strong><Badge variant="secondary">Lagret</Badge><p className="subtle">{item.date} · {item.kind==="night"?"Natt til":"Dag"}</p></div>)}
      {drafts.map(item=><div className="receipt-item" key={item.id}>
        <div className="wrap"><strong>{item.label}</strong><Badge variant="outline">{acceptedIds.includes(item.id)?"Lagt i registreringen":"Ikke lagret"}</Badge></div>
        <p className="subtle">{item.clarification??(item.type==="note"?"Valgfritt forslag til kortnotat.":"Kontroller at forslaget stemmer.")}</p>
        {onSuggestion&&item.type!=="medical"&&item.date===date&&item.kind===kind?<>
          <details><summary className="subtle cursor-pointer">Se eller endre forslaget</summary><Clarification disabled={pending} ordinal={capture.items.findIndex(candidate=>candidate.id===item.id)+1} item={item} onChange={next=>setDrafts(all=>all.map(old=>old.id===next.id?next:old))}/></details>
          <Button type="button" size="sm" variant="outline" disabled={saving||pending||acceptedIds.includes(item.id)} onClick={()=>void acceptSuggestion(item)}>Bruk i registreringen</Button>
        </>:<Clarification ordinal={capture.items.findIndex(candidate=>candidate.id===item.id)+1} item={item} onChange={next=>setDrafts(all=>all.map(old=>old.id===next.id?next:old))}/>}
        <Button type="button" size="sm" variant="ghost" disabled={pending||acceptedIds.includes(item.id)} onClick={()=>setDrafts(all=>all.map(old=>old.id===item.id?{...old,status:"dismissed"}:old))}>Utelat opplysningen</Button>
      </div>)}
      {drafts.some(i=>i.status==="saved"||i.status==="dismissed")&&<Button type="button" disabled={saving||pending} onClick={resolve}>Lagre avklaringer</Button>}
      {capture.items.some(i=>i.status==="saved")&&capture.status!=="undone"&&<><p className="subtle">Angre gjenoppretter hele registreringen slik den var før denne lagringen.</p><Button type="button" variant="outline" disabled={saving||pending} onClick={undo}><Undo2 data-icon="inline-start"/>Angre det som ble lagret</Button></>}
      <Dialog><DialogTrigger asChild><Button type="button" variant="ghost" size="sm" disabled={saving||pending||acceptedIds.length>0}><Trash2 data-icon="inline-start"/>Slett tekst og utkast</Button></DialogTrigger><DialogContent><DialogHeader><DialogTitle>Slett teksten og utkastene?</DialogTitle><DialogDescription>Teksten og behandlingshistorikken slettes. Lagrede registreringer beholdes.</DialogDescription></DialogHeader><Button type="button" variant="destructive" disabled={pending} onClick={deleteCapture}>Slett tekst og utkast permanent</Button></DialogContent></Dialog>
    </section>}
  </div>;
}
