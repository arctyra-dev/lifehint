"use client";

import Link from "next/link";
import type { DayContextView } from "@/contracts";
import { useResource } from "@/hooks/use-resource";
import { ErrorState } from "@/components/common";
import { InsightView } from "@/components/data-views";
import { JournalRegistration } from "@/components/journal-registration";
import { DailyDateNavigation, type DailyDateNavigationProps } from "@/components/daily-date-navigation";
import styles from "./daily-detail.module.css";

export function DailyObservation({ context }: { context: DayContextView }) {
  const garminNeedsAttention = context.connections?.some(connection => connection.provider === "garmin" && ["error", "expired"].includes(connection.status));
  if (!context.insight && !garminNeedsAttention) return null;
  return <section className={styles.context} aria-label="Dagsobservasjon">
    <h2 className="sr-only">Dagsobservasjon</h2>
    {context.insight && <article className={`${styles.observation}${context.insight.category === "observation" ? " insight-featured" : ""}`} aria-label={context.insight.title}>
      <InsightView insight={context.insight}/>
    </article>}
    {garminNeedsAttention && <p className={styles.notice}>Garmin-tilkoblingen trenger oppfølging. <Link href="/settings#tilkoblinger" className="text-primary underline">Garmin-innstillinger</Link></p>}
  </section>;
}

/** Both entry points read each period once; summary context never repeats getDay. */
export function DailyDetail({ date, today = false, dateNavigation }: { date: string; today?: boolean; dateNavigation: Omit<DailyDateNavigationProps, "date"> }) {
  const context = useResource<DayContextView>(`day-context?date=${date}`);
  return <div className={styles.detail}>
    <DailyDateNavigation date={date} {...dateNavigation}/>
    <JournalRegistration date={date} today={today} onSaved={context.reload}/>
    {context.loading && <p className="subtle" role="status">Henter dagsobservasjon …</p>}
    {context.error && <ErrorState message={context.error} retry={context.reload}/>}
    {context.data && <DailyObservation context={context.data}/>}
  </div>;
}
