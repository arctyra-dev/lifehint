"use client";

import { useId } from "react";
import Link from "next/link";
import { ArrowUpRight, Moon, Sun } from "lucide-react";
import type { DayView } from "@/contracts";
import { formatDate } from "@/hooks/use-resource";
import styles from "./diary-date-card.module.css";
import { DailyMetricSummary } from "@/components/daily-metric-summary";

function DiarySummary({ day, kind }: { day?: DayView; kind: "day" | "night" }) {
  const value = kind === "day" ? day?.entry?.energy : day?.entry?.quality;
  return <div className={styles.summary} data-diary-period={kind}>
    <h3>{kind === "night" ? <Moon aria-hidden="true"/> : <Sun aria-hidden="true"/>}{kind === "night" ? "Natten til" : "Dagen"}</h3>
    <p className="subtle">{value != null ? `${kind === "day" ? "Energi" : "Opplevd søvn"} ${value} av 5` : day?.entry ? "Ikke vurdert" : "Ingen egenregistrering"}</p>
    {day?.entry?.note && <p className="line-clamp-2 break-words text-sm">{day.entry.note}</p>}
    {kind === "night" && day?.sleep?.durationSeconds != null && <p className="subtle">Søvn {Math.floor(day.sleep.durationSeconds / 3600)} t {Math.floor(day.sleep.durationSeconds % 3600 / 60)} min</p>}
    {kind === "day" && !!day?.activities.length && <p className="subtle">{day.activities.length} {day.activities.length === 1 ? "aktivitet" : "aktiviteter"}</p>}
  </div>;
}

export function DiaryDateCard({ date, day, night, href }: { date: string; day?: DayView; night?: DayView; href: string }) {
  const title = useId();
  return <article className={styles.article}><Link href={href} className={styles.card} aria-labelledby={title}>
    <header className={styles.heading}><h2 id={title}>{formatDate(date)}</h2><span className={styles.open}>Åpne dagen<ArrowUpRight aria-hidden="true"/></span></header>
    <div className={styles.periods}><DiarySummary day={night} kind="night"/><DiarySummary day={day} kind="day"/></div>
    <DailyMetricSummary metrics={[...(night?.metrics ?? []), ...(day?.metrics ?? [])]}/>
  </Link></article>;
}
