"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHeading, ErrorState } from "@/components/common";
import { DailyDetail } from "@/components/daily-detail";
import { confirmDiscardDrafts } from "@/components/navigation-guard";
import { useSession } from "@/components/providers";
import { localDate, formatDate, shiftDate } from "@/hooks/use-resource";
import { validHistoryDate } from "../history-model";
import styles from "@/components/daily-detail.module.css";
export default function HistoryDay({ date, kind, from, to, source, view }: { date: string; kind?: string; from?: string; to?: string; source?: string; view?: string }) {
  const { session } = useSession(); const router = useRouter(); const today = localDate(session?.profile?.timeZone);
  const valid = validHistoryDate(date, today); const context = new URLSearchParams();
  if (from && validHistoryDate(from, today)) context.set("from", from);
  if (to && validHistoryDate(to, today)) context.set("to", to);
  if (source) context.set("source", source);
  if (kind === "day" || kind === "night") context.set("kind", kind);
  if (view === "diary" || view === "development") context.set("view", view);
  const previous = shiftDate(date, -1), next = shiftDate(date, 1);
  return <div className={styles.historicalPage}><Button asChild variant="ghost" className="w-fit"><Link href={`/history?${context}`}>Tilbake til dagboken</Link></Button><PageHeading title={`${formatDate(date,false)}${date.slice(0,4)!==today.slice(0,4)?` ${date.slice(0,4)}`:""}`}/>{!valid ? <ErrorState message="Denne datoen ligger frem i tid. Velg i dag eller en tidligere dato i dagboken."/> : <DailyDetail key={date} date={date} dateNavigation={{previous:`/history/${previous}?${context}`,next:next<=today?`/history/${next}?${context}`:undefined,maxDate:today,onSelectDate:value=>{if(validHistoryDate(value,today)&&value!==date&&confirmDiscardDrafts())router.push(`/history/${value}?${context}`);}}}/>}</div>;
}
