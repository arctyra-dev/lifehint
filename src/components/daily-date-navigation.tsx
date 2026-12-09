"use client";

import Link from "next/link";
import { ChevronLeft, ChevronRight, Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDate } from "@/hooks/use-resource";
import styles from "./daily-detail.module.css";

type Destination = string | (() => void);
export interface DailyDateNavigationProps { date: string; maxDate?: string; previous: Destination; next?: Destination; onSelectDate?: (date: string) => void }
function DateControl({ destination, previous = false }: { destination?: Destination; previous?: boolean }) {
  const label = previous ? "Forrige dag" : "Neste dag";
  const icon = previous ? <ChevronLeft aria-hidden="true"/> : <ChevronRight aria-hidden="true"/>;
  return typeof destination === "string" ? <Button variant="outline" size="icon-lg" className="size-11" asChild><Link href={destination} aria-label={label}>{icon}</Link></Button> : <Button type="button" variant="outline" size="icon-lg" className="size-11 aria-disabled:pointer-events-none aria-disabled:opacity-50" aria-label={label} aria-disabled={!destination} onClick={destination}>{icon}</Button>;
}
export function DailyDateNavigation({ date, maxDate, previous, next, onSelectDate }: DailyDateNavigationProps) {
  return <nav className={styles.dateBar} aria-label="Gå til registrering">
    <DateControl previous destination={previous}/>
    <div className={styles.dateCenter}>{onSelectDate && <Input className={styles.dateInput} type="date" aria-label="Registrer eller endre dato" value={date} max={maxDate} onChange={event => onSelectDate(event.target.value)}/>}
      <div className={styles.periodLinks}><a href="#night"><Moon aria-hidden="true"/>Natt</a><a href="#day"><Sun aria-hidden="true"/>Dag</a></div></div>
    <DateControl destination={next}/>
    <span className="sr-only" role="status">{formatDate(date)}</span></nav>;
}
