"use client";

import { useCallback, useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
import type { DayView, EntryKind, Place } from "@/contracts";
import { ErrorState, Loading } from "@/components/common";
import { EntryForm } from "@/components/entry-form";
import { Activities, Weather } from "@/components/data-views";
import { DayMeasurements, SleepView } from "@/components/journal-measurements";
import { useDraftGuard } from "@/components/navigation-guard";
import { useResource } from "@/hooks/use-resource";
import { metricDisplay } from "@/lib/metric-display";
import { api } from "@/lib/api-client";

// The worker can finish after the first render. Refresh only the weather shown,
// so a late response or a network error never replaces an active journal draft.
function PendingDefaultWeather({ date, kind, version }: { date: string; kind: EntryKind; version: string }) {
  const [result, setResult] = useState<DayView["weather"]>(null);
  useEffect(() => {
    const controller = new AbortController();
    const delays = [4000, 12000, 25000, 35000];
    let timer: number;
    async function check() {
      try {
        const day = await api<DayView>(`day?date=${date}&kind=${kind}`, { signal: controller.signal });
        if (controller.signal.aborted || day.registrationContext?.source !== "default" || day.registrationContext.placeVersionId !== version) return;
        if (day.weather) { setResult(day.weather); return; }
      } catch {
        if (controller.signal.aborted) return;
      }
      const delay = delays.shift();
      if (delay) timer = window.setTimeout(check, delay);
    }
    timer = window.setTimeout(check, delays.shift());
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [date, kind, version]);
  return result && <details className="register-support"><summary>Vær og omgivelser</summary><div className="pt-4"><Weather weather={result}/></div></details>;
}

function JournalPeriod({ date, kind, today, places, onSaved, onPlacesRefresh, refreshToken }: { date: string; kind: EntryKind; today: boolean; places: Place[]; onSaved?: () => void; onPlacesRefresh: () => void; refreshToken: number }) {
  const resource = useResource<DayView>(`day?date=${date}&kind=${kind}`);
  const { reload } = resource;
  useEffect(() => { if (refreshToken > 0) reload(); }, [refreshToken, reload]);
  const [formDirty, setFormDirty] = useState(false);
  useDraftGuard(formDirty);
  const refresh = useCallback(() => { reload(); onSaved?.(); }, [reload, onSaved]);
  useEffect(() => {
    const onAgentChange = (event: Event) => {
      const { detail } = event as CustomEvent<{ date: string; kind: EntryKind }>;
      if (!formDirty && detail?.date === date && detail.kind === kind) refresh();
    };
    window.addEventListener("lifehint:agent-journal-changed", onAgentChange);
    return () => window.removeEventListener("lifehint:agent-journal-changed", onAgentChange);
  }, [date, kind, formDirty, refresh]);
  const night = kind === "night";
  const context = resource.data?.registrationContext;
  const waitingForDefault = today && !resource.data?.weather && context?.source === "default" && context.placeVersionId;
  const title = night ? today ? "Natten til i dag" : "Natten til denne dagen" : today ? "Dagen i dag" : "Denne dagen";
  const steps = resource.data?.metrics.find(metric => metric.code === "steps");
  return <section id={kind} className={`journal-period journal-${kind}`} aria-labelledby={`journal-${kind}-heading`} tabIndex={-1}>
    {!resource.data&&<header className="journal-period-heading">{night?<Moon aria-hidden="true"/>:<Sun aria-hidden="true"/>}<h2 id={`journal-${kind}-heading`}>{title}</h2></header>}
    {resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
    {resource.data && <><EntryForm title={title} day={resource.data} places={places} onRefresh={refresh} onDirtyChange={setFormDirty} onPlacesRefresh={onPlacesRefresh}/>
      {night ? <div className="journal-measurements">
        <h3 className="section-label">Søvnmålinger</h3>
        <SleepView sleep={resource.data.sleep} metrics={resource.data.metrics} timeZone={resource.data.registrationContext?.timeZone}/>
      </div> : <>
        <div className="journal-measurements"><DayMeasurements metrics={resource.data.metrics} date={date} today={today} garminHrv={resource.data.garminHrv}/></div>
        <div className="journal-measurements">
          <h3 className="section-label">Aktivitet</h3>
          {steps && <p className="subtle">Skritt: {metricDisplay(steps).value}</p>}
          <Activities activities={resource.data.activities}/>
        </div>
      </>}
      {resource.data.events.map(event => <div key={event.id}><strong>{event.title}</strong><p className="subtle">{event.notes}</p></div>)}
      {night && resource.data.weather && <details className="register-support"><summary>Vær og omgivelser</summary><div className="pt-4"><Weather weather={resource.data.weather} moon={resource.data.moon}/></div></details>}
      {night && !resource.data.weather && resource.data.moon && <details className="register-support"><summary>Månefase</summary><div className="pt-4"><Weather weather={null} moon={resource.data.moon} moonOnly/></div></details>}
      {waitingForDefault ? <PendingDefaultWeather key={date + waitingForDefault} date={date} kind={kind} version={waitingForDefault}/> :
        !night && (resource.data.weather || resource.data.moon) && <details className="register-support"><summary>Vær og omgivelser</summary><div className="pt-4"><Weather weather={resource.data.weather}/></div></details>}
    </>}
  </section>;
}

type JournalRegistrationProps = {
  date: string;
  today?: boolean;
  onSaved?: () => void;
};

export function JournalRegistration({ date, today = false, onSaved }: JournalRegistrationProps) {
  const places = useResource<{ places: Place[] }>("places");
  const { reload: reloadPlaces } = places;
  const [refreshToken, setRefreshToken] = useState(0);
  const refreshPlaces = useCallback(() => { reloadPlaces(); setRefreshToken(value => value + 1); }, [reloadPlaces]);
  useEffect(() => {
    const kind = location.hash.slice(1) || new URLSearchParams(location.search).get("kind");
    if (kind === "night" || kind === "day") document.getElementById(kind)?.focus();
  }, []);
  return <div className="journal-registration">
    {places.error && <ErrorState message={places.error} retry={places.reload}/>}
    {(["night", "day"] as const).map(kind => <JournalPeriod key={`${date}:${kind}`} date={date} kind={kind} today={today} places={places.data?.places ?? []} onSaved={onSaved} onPlacesRefresh={refreshPlaces} refreshToken={refreshToken}/>)}
  </div>;
}
