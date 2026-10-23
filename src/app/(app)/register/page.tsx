"use client";
import { Suspense, useCallback, useState } from "react";
import { useSearchParams } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { nb } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { PageHeading, ErrorState, Loading } from "@/components/common";
import { SleepView, Weather } from "@/components/data-views";
import { EntryForm } from "@/components/entry-form";
import { VoiceCapture } from "@/components/voice-capture";
import { useSession } from "@/components/providers";
import { calendarDate, formatDate, isValidLocalDate, localDate, shiftDate, useResource } from "@/hooks/use-resource";
import type { DayView, EntryKind, Place } from "@/contracts";

function RegisterDay({ date, kind }: { date: string; kind: EntryKind }) {
  const resource = useResource<DayView>(`day?date=${date}&kind=${kind}`);
  const { reload } = resource;
  const places = useResource<{ places: Place[] }>("places");
  const reset = useCallback(() => reload(), [reload]);
  const voiceSaved = useCallback(() => reload(), [reload]);
  return <div className="register-grid"><section className="register-panel">{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>} {places.error && <ErrorState message={places.error} retry={places.reload}/>} {resource.data && <EntryForm day={resource.data} places={places.data?.places ?? []} onUndo={reset} onRefresh={reload}/>}</section><aside className="register-panel"><VoiceCapture date={date} kind={kind} onSaved={voiceSaved}/>{resource.data?.sleep && <div><h2 className="section-label">Fra målingene · natten til {formatDate(date, false)}</h2><SleepView sleep={resource.data.sleep}/></div>}{resource.data?.weather && <Weather weather={resource.data.weather}/>}</aside></div>;
}
function RegisterView({ initialDate, initialKind }: { initialDate: string | null; initialKind: string | null }) {
  const { session } = useSession(); const today = localDate(session?.profile?.timeZone); const [date, setDate] = useState(initialDate && isValidLocalDate(initialDate) && initialDate <= today ? initialDate : today); const [kind, setKind] = useState<EntryKind>(initialKind === "night" ? "night" : "day"); const [open, setOpen] = useState(false);
  return <><PageHeading title="Registrer" description={kind === "night" ? `Natten til ${formatDate(date)}` : `${formatDate(date)} · dagen før natten til ${formatDate(shiftDate(date, 1), false)}`}/><div className="max-w-xl stack"><Popover open={open} onOpenChange={setOpen}><PopoverTrigger asChild><Button variant="outline" className="date-trigger"><CalendarDays data-icon="inline-start"/><div><span>Registrerer for</span><strong>{formatDate(date)}</strong></div></Button></PopoverTrigger><PopoverContent className="w-auto p-0" align="start"><Calendar mode="single" locale={nb} selected={new Date(`${date}T12:00:00`)} disabled={{ after: new Date(`${today}T23:59:59`) }} onSelect={(value) => { if (value) { setDate(calendarDate(value)); setOpen(false); } }}/></PopoverContent></Popover><div className="wrap"><Button size="sm" variant={date === today ? "secondary" : "outline"} onClick={() => setDate(today)}>I dag</Button><Button size="sm" variant={date === shiftDate(today, -1) ? "secondary" : "outline"} onClick={() => setDate(shiftDate(today, -1))}>I går</Button>{date < today && <span className="subtle">Etterregistrering · opplysningene lagres i dag</span>}</div><ToggleGroup type="single" value={kind} onValueChange={(value) => value && setKind(value as EntryKind)} className="w-full" aria-label="Dag eller natt til"><ToggleGroupItem value="day" className="flex-1">Dag</ToggleGroupItem><ToggleGroupItem value="night" className="flex-1">Natt til</ToggleGroupItem></ToggleGroup></div><RegisterDay key={`${date}:${kind}`} date={date} kind={kind}/></>;
}
function RegisterContent() { const search = useSearchParams(); const date = search.get("date"); const kind = search.get("kind"); return <RegisterView key={`${date}:${kind}`} initialDate={date} initialKind={kind}/>; }
export default function Register() { return <Suspense fallback={<Loading/>}><RegisterContent/></Suspense>; }
