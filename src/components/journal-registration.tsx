"use client";

import { useCallback, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import type { DayView, EntryKind, Place } from "@/contracts";
import { ErrorState, Loading } from "@/components/common";
import { EntryForm } from "@/components/entry-form";
import { Activities, SleepView, Weather } from "@/components/data-views";
import { useDraftGuard } from "@/components/navigation-guard";
import { useResource } from "@/hooks/use-resource";
import { metricDisplay } from "@/lib/metric-display";

function JournalPeriod({ date, kind, today, places, onSaved, onPlacesRefresh, refreshToken }: { date: string; kind: EntryKind; today: boolean; places: Place[]; onSaved?: () => void; onPlacesRefresh: () => void; refreshToken: number }) {
  const resource = useResource<DayView>(`day?date=${date}&kind=${kind}`);
  const { reload } = resource;
  useEffect(() => { if (refreshToken > 0) reload(); }, [refreshToken, reload]);
  const [formDirty, setFormDirty] = useState(false);
  useDraftGuard(formDirty);
  const refresh = useCallback(() => { reload(); onSaved?.(); }, [reload, onSaved]);
  const night = kind === "night";
  const title = night ? today ? "Natten til i dag" : "Natten til denne dagen" : today ? "Dagen i dag" : "Denne dagen";
  const steps = resource.data?.metrics.find(metric => metric.code === "steps");
  return <section id={kind} className={`journal-period journal-${kind}`} aria-labelledby={`journal-${kind}-heading`} tabIndex={-1}>
    {!resource.data&&<header className="journal-period-heading">{night?<Moon aria-hidden="true"/>:<Sun aria-hidden="true"/>}<h2 id={`journal-${kind}-heading`}>{title}</h2></header>}
    {resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
    {resource.data && <><EntryForm title={title} day={resource.data} places={places} onRefresh={refresh} onDirtyChange={setFormDirty} onPlacesRefresh={onPlacesRefresh}/>
      <div className="journal-measurements"><h3 className="section-label">{night ? "Søvnmålinger" : "Aktivitet"}</h3>{night ? <SleepView sleep={resource.data.sleep}/> : <>{steps && <p className="subtle">Skritt: {metricDisplay(steps).value}</p>}<Activities activities={resource.data.activities}/></>}</div>
      {resource.data.events.map(event => <div key={event.id}><strong>{event.title}</strong><p className="subtle">{event.notes}</p></div>)}
      {night && resource.data.weather && <details className="register-support"><summary>Vær og omgivelser</summary><div className="pt-4"><Weather weather={resource.data.weather} moon={resource.data.moon}/></div></details>}
      {night && !resource.data.weather && resource.data.moon && <details className="register-support"><summary>Månefase</summary><div className="pt-4"><Weather weather={null} moon={resource.data.moon} moonOnly/></div></details>}
      {!night && (resource.data.weather || resource.data.moon) && <details className="register-support"><summary>Vær og omgivelser</summary><div className="pt-4"><Weather weather={resource.data.weather}/></div></details>}
    </>}
  </section>;
}

export function JournalRegistration({ date, today = false, onSaved }: { date: string; today?: boolean; onSaved?: () => void }) {
  const places = useResource<{ places: Place[] }>("places");
  const { reload: reloadPlaces } = places;
  const [refreshToken, setRefreshToken] = useState(0);
  const refreshPlaces = useCallback(() => { reloadPlaces(); setRefreshToken(value => value + 1); }, [reloadPlaces]);
  useEffect(() => {
    const kind = location.hash.slice(1) || new URLSearchParams(location.search).get("kind");
    if (kind === "night" || kind === "day") document.getElementById(kind)?.focus();
  }, [date]);
  return <><nav className="journal-shortcuts" aria-label="Gå til registrering"><a href="#night"><Moon aria-hidden="true"/>Natt</a><a href="#day"><Sun aria-hidden="true"/>Dag</a></nav><div className="journal-registration">{places.error && <ErrorState message={places.error} retry={places.reload}/>}{(["night", "day"] as const).map(kind => <JournalPeriod key={`${date}:${kind}`} date={date} kind={kind} today={today} places={places.data?.places ?? []} onSaved={onSaved} onPlacesRefresh={refreshPlaces} refreshToken={refreshToken}/>)}</div></>;
}
