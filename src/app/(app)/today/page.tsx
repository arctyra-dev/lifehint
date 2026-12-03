"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ErrorState, Loading, PageHeading } from "@/components/common";
import { InsightView, MetricCards } from "@/components/data-views";
import { Button } from "@/components/ui/button";
import { confirmDiscardDrafts, useHasUnsavedDrafts } from "@/components/navigation-guard";
import { JournalRegistration } from "@/components/journal-registration";
import { useResource, localDate, formatDate } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";
import type { DashboardView } from "@/contracts";
export default function Today() {
  const { session } = useSession();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(timer); }, []);
  const candidateDate = localDate(session?.profile?.timeZone, now);
  const dirty = useHasUnsavedDrafts();
  const [date, setDate] = useState(candidateDate);
  if (date !== candidateDate && !dirty) setDate(candidateDate);
  const { data, error, loading, reload } = useResource<DashboardView>(`dashboard?date=${date}`);
  const garminNeedsAttention = data?.connections?.some(c => c.provider === "garmin" && (c.status === "error" || c.status === "expired"));
  return <><PageHeading title={formatDate(date, false)} description={date === candidateDate ? "I dag" : "Registreringen gjelder fortsatt denne datoen"} action={date !== candidateDate ? <Button onClick={() => { if (confirmDiscardDrafts()) setDate(candidateDate); }}>Bytt til i dag</Button> : undefined}/><JournalRegistration key={date} date={date} today={date === candidateDate} onSaved={reload}/>{loading && <Loading/>}{error && <ErrorState message={error} retry={reload}/>}{data && <div className="day-story">{data.insight && <section className="daily-status" aria-label="Dagsstatus"><InsightView insight={data.insight}/></section>}{garminNeedsAttention && <p className="source-notice">Garmin-tilkoblingen trenger oppfølging. <Link href="/settings" className="text-primary underline">Åpne innstillinger</Link></p>}{!!data.metrics?.length && <MetricCards metrics={data.metrics} hideSleep/>}</div>}</>;
}
