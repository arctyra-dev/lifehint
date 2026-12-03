"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeading, ErrorState } from "@/components/common";
import { JournalRegistration } from "@/components/journal-registration";
import { confirmDiscardDrafts } from "@/components/navigation-guard";
import { useSession } from "@/components/providers";
import { localDate, formatDate, shiftDate } from "@/hooks/use-resource";
import { validHistoryDate } from "../history-model";
export default function HistoryDay({ date, kind, from, to, source }: { date: string; kind?: string; from?: string; to?: string; source?: string }) {
  const { session } = useSession(); const router = useRouter(); const today = localDate(session?.profile?.timeZone);
  const valid = validHistoryDate(date, today); const context = new URLSearchParams();
  if (from && validHistoryDate(from, today)) context.set("from", from);
  if (to && validHistoryDate(to, today)) context.set("to", to);
  if (source) context.set("source", source);
  if (kind === "day" || kind === "night") context.set("kind", kind);
  const previous = shiftDate(date, -1), next = shiftDate(date, 1);
  return <><Button asChild variant="ghost" className="mb-4 w-fit"><Link href={`/history?${context}`}>Tilbake til dagboken</Link></Button><PageHeading title={formatDate(date)} description="Natten til og dagen, samlet på én dato."/><nav className="flex flex-wrap items-center gap-2" aria-label="Bla mellom datoer"><Button variant="outline" asChild><Link href={`/history/${previous}?${context}`}>Forrige dag</Link></Button><Input aria-label="Registrer eller endre dato" className="w-auto" type="date" max={today} value={date} onChange={event => { const value = event.target.value; if (validHistoryDate(value, today) && value !== date && confirmDiscardDrafts()) router.push(`/history/${value}?${context}`); }}/>{next <= today && <Button variant="outline" asChild><Link href={`/history/${next}?${context}`}>Neste dag</Link></Button>}</nav>{!valid ? <ErrorState message="Denne datoen ligger frem i tid. Velg i dag eller en tidligere dato i dagboken."/> : <JournalRegistration key={date} date={date}/>}</>;
}
