"use client";

import type { ReactNode } from "react";
import { CalendarDays, Check, HeartPulse } from "lucide-react";
import type { HealthEvent } from "@/contracts";
import { HealthEventMetrics } from "@/components/health-event-metrics";
import { formatDate } from "@/hooks/use-resource";
import styles from "./health-events.module.css";

const typeLabels = { illness: "Sykdom", injury: "Skade", other: "Annen hendelse" };
const sectionLabels: Record<string, string> = { interventions: "Oppgitte tiltak", sleep: "Søvn", wearables: "Oppgitte målinger", turning_point: "Endring i forløpet" };
export function EventDescription({ notes }: { notes: string }) {
  // Presentation only: never infer clinical facts or change the persisted original.
  const sections = notes.split(/(?:^|\s)##\s+/).filter(Boolean);
  return <div className={styles.description}>{sections.map((text, index) => {
    const match = /^([a-z_]+)(?:\s|$)([\s\S]*)/i.exec(text);
    const label = match ? sectionLabels[match[1].toLowerCase()] : null;
    if(match?.[1].toLowerCase()==="wearables")return <details key={index}><summary>Eldre notat om målinger</summary><p>{match[2]}</p></details>;
    return <div key={index}>{label && <h5>{label}</h5>}<p>{label ? match![2] : text}</p></div>;
  })}</div>;
}
export function HealthEventCard({ event, children }: { event: HealthEvent; children?: ReactNode }) {
  return <article className={styles.card} aria-label={event.title}>
    <header className={styles.heading}><div><span className={styles.type}><HeartPulse aria-hidden="true"/>{typeLabels[event.type]}</span><h3>{event.title}</h3><p className={styles.date}><CalendarDays aria-hidden="true"/><time dateTime={event.startDate}>{formatDate(event.startDate)}</time><span>–</span>{event.endDate ? <time dateTime={event.endDate}>{formatDate(event.endDate)}</time> : <span>Sluttdato ikke oppgitt</span>}</p></div>{children}</header>
    {event.importConflict && <p role="status" className="text-sm">Nye kildeopplysninger må gjennomgås. Dine lagrede endringer er beholdt.</p>}
    {event.notes && <EventDescription notes={event.notes}/>}
    {!!event.symptoms?.length && <section aria-label="Symptomer"><h4>Symptomer</h4><div className={styles.badges}>{event.symptoms.map(symptom => <span className={styles.badge} key={symptom.code}>{symptom.label}{symptom.severity ? ` · ${symptom.severity}/5` : ""}</span>)}</div>{event.symptoms.some(symptom => symptom.notes) && <dl className={styles.symptomNotes}>{event.symptoms.filter(symptom => symptom.notes).map(symptom => <div key={symptom.code}><dt>{symptom.label}</dt><dd>{symptom.notes}</dd></div>)}</dl>}</section>}
    {!!event.factors?.length && <section aria-label="Faktorer"><h4>Faktorer</h4><div className={styles.badges}>{event.factors.map(factor => <span className={styles.badge} key={factor.code}><Check aria-hidden="true"/>{factor.label}{factor.value === false ? " · nei" : factor.value === null ? " · ukjent" : factor.value !== true ? ` · ${factor.value}` : ""}</span>)}</div></section>}
    {!!event.actions?.length && <section aria-label="Dette gjorde jeg"><h4>Dette gjorde jeg</h4><ul className={styles.actions}>{event.actions.map(action => <li key={action.id}><strong>{action.title}</strong>{action.details && <p>{action.details}</p>}</li>)}</ul></section>}
    <HealthEventMetrics eventId={event.id} revision={event.revision}/>
  </article>;
}
