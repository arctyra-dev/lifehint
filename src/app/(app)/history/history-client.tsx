"use client";

import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, ChartNoAxesCombined, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, ErrorState, Loading, PageHeading } from "@/components/common";
import { DiaryDateCard } from "@/components/diary-date-card";
import { SectionDisclosure } from "@/components/section-disclosure";
import { useSession } from "@/components/providers";
import { formatDate, localDate, shiftDate, useResource } from "@/hooks/use-resource";
import { historyDefaultMetrics, historyMetricOptions, historyMetricPresets, historyTrendDates, historyTrendPanels } from "@/lib/history-chart";
import type { DayView } from "@/contracts";
import { filterHistorySource, groupHistoryDates, hasHistoryData, validHistoryDate, visibleHistoryMetrics } from "./history-model";
import styles from "./history-client.module.css";

const sources = [
  ["all", "Alle kilder"], ["manual", "Egenregistrert"], ["garmin", "Garmin"], ["sheet", "Søvnhistorikk"],
  ["prototype", "Importert"], ["demo", "Syntetisk demo"], ["met", "MET"], ["frost", "Frost"],
];
const periods = [
  ["7", "7 dager"], ["30", "30 dager"], ["90", "90 dager"], ["365", "12 måneder"], ["custom", "Velg datoer"],
];
const HistoryCharts = dynamic(() => import("./history-charts").then(module => module.HistoryCharts), { loading: () => <Loading/> });
type Preset = (typeof historyMetricPresets)[number]["key"];

interface HistoryClientProps {
  initialDate?: string;
  initialKind?: string;
  initialView?: string;
  initialFrom?: string;
  initialTo?: string;
  initialSource?: string;
}

export default function HistoryClient({ initialDate, initialKind, initialView, initialFrom, initialTo, initialSource }: HistoryClientProps) {
  const router = useRouter();
  const { session } = useSession();
  const today = localDate(session?.profile?.timeZone);
  const legacyDate = initialDate && validHistoryDate(initialDate, today) ? initialDate : undefined;
  const initialDiary = initialView === "diary" || (initialView !== "development" && (legacyDate || initialKind));
  const [registerDate, setRegisterDate] = useState(legacyDate);
  const [range, setRange] = useState(initialFrom || initialTo || legacyDate ? "custom" : "30");
  const [customFrom, setCustomFrom] = useState(initialFrom ?? legacyDate ?? shiftDate(today, -29));
  const [customTo, setCustomTo] = useState(initialTo ?? legacyDate ?? today);
  const [source, setSource] = useState(sources.some(([key]) => key === initialSource) ? initialSource! : "all");
  const [view, setView] = useState(initialDiary ? "diary" : "development");
  const [preset, setPreset] = useState<Preset>("sleep");
  const [selection, setSelection] = useState<string[] | null>(null);
  const [metricSearch, setMetricSearch] = useState("");

  const from = range === "custom" ? customFrom : shiftDate(today, 1 - Number(range));
  const to = range === "custom" ? customTo : today;
  const valid = validHistoryDate(from, today) && validHistoryDate(to, today) && from <= to && (Date.parse(to) - Date.parse(from)) / 86400000 <= 366;
  const query = new URLSearchParams({ from, to });
  if (view === "development") {
    query.set("view", "trends");
    if (source !== "all") query.set("source", source);
  }
  const resource = useResource<{ days: DayView[] }>(valid ? `history?${query}` : null);
  const days = useMemo(() => filterHistorySource(resource.data?.days ?? [], source), [resource.data, source]);
  const groups = useMemo(() => view === "diary" ? groupHistoryDates(days) : [], [days, view]);
  const metricOptions = useMemo(() => view === "development" ? historyMetricOptions(days) : [], [days, view]);
  const presetCodes = historyMetricPresets.find(candidate => candidate.key === preset)!.codes;
  const presetApplies = metricOptions.some(([, metric]) => (presetCodes as readonly string[]).includes(metric.code));
  const selected = useMemo(
    () => (selection ?? historyDefaultMetrics(metricOptions, presetCodes)).filter(key => metricOptions.some(([available]) => key === available)),
    [metricOptions, presetCodes, selection],
  );
  const panels = useMemo(() => historyTrendPanels(days, metricOptions, selected), [days, metricOptions, selected]);
  const visibleMetrics = visibleHistoryMetrics(metricOptions, selected, metricSearch);
  const context = new URLSearchParams({ from, to, source, view: "diary" });
  if (initialKind === "day" || initialKind === "night") context.set("kind", initialKind);
  const rangeLabel = valid ? `${formatDate(from, false)} – ${formatDate(to, false)}` : "Velg gyldige datoer";

  function selectRange(value: string) {
    if (!value) return;
    if (value === "custom" && range !== "custom") {
      setCustomFrom(from);
      setCustomTo(to);
    }
    setRange(value);
  }

  return <>
    <PageHeading title="Dagbok" description="Følg målingene dine over tid, eller gå til en bestemt dag."/>
    <Tabs value={view} onValueChange={setView}>
      <TabsList aria-label="Visning av dagbok">
        <TabsTrigger value="development"><ChartNoAxesCombined aria-hidden="true"/>Utvikling</TabsTrigger>
        <TabsTrigger value="diary"><CalendarDays aria-hidden="true"/>Datoer</TabsTrigger>
      </TabsList>
      <section className={styles.filters} aria-labelledby="history-controls-title">
        <div className={styles.filterTitle}>
          <h2 id="history-controls-title">Tidsrom og datakilde</h2>
          <p className="subtle">{rangeLabel}</p>
        </div>
        <div className={styles.rangeControls}>
          <ToggleGroup type="single" value={range} onValueChange={selectRange} variant="outline" aria-label="Tidsrom" className={styles.periods}>
            {periods.map(([key, label]) => <ToggleGroupItem key={key} value={key}>{label}</ToggleGroupItem>)}
          </ToggleGroup>
          <Field className={styles.sourceField}>
            <FieldLabel htmlFor="history-source" className="sr-only">Datakilde</FieldLabel>
            <Select value={source} onValueChange={setSource}>
              <SelectTrigger id="history-source"><SelectValue/></SelectTrigger>
              <SelectContent><SelectGroup>{sources.map(([key, label]) => <SelectItem key={key} value={key}>{label}</SelectItem>)}</SelectGroup></SelectContent>
            </Select>
          </Field>
        </div>
        {range === "custom" && <FieldGroup className={styles.customDates}>
          <Field><FieldLabel htmlFor="from">Fra</FieldLabel><Input id="from" type="date" max={to < today ? to : today} value={from} onChange={event => setCustomFrom(event.target.value)}/></Field>
          <Field><FieldLabel htmlFor="to">Til</FieldLabel><Input id="to" type="date" min={from} max={today} value={to} onChange={event => setCustomTo(event.target.value)}/></Field>
        </FieldGroup>}
      </section>
      {!valid && <ErrorState message="Velg gyldige datoer frem til i dag, og et tidsrom på opptil ett år."/>}
      {resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
      <TabsContent value="development">
        {resource.loading && <Loading/>}
        {resource.data && (metricOptions.length > 0 ? <section aria-labelledby="history-trends-title" className={styles.trends}>
          <h2 id="history-trends-title">Måletrender</h2>
          <ToggleGroup type="single" variant="outline" value={selection === null && presetApplies ? preset : ""}
            aria-label="Målepakker" className={styles.presets} onValueChange={value => {
              if (value) { setPreset(value as Preset); setSelection(null); }
            }}>
            {historyMetricPresets.map(group => <ToggleGroupItem key={group.key} value={group.key}
              disabled={!metricOptions.some(([, metric]) => (group.codes as readonly string[]).includes(metric.code))}>
              {group.label}
            </ToggleGroupItem>)}
          </ToggleGroup>
          <SectionDisclosure title="Velg målinger" summary={`${selected.length} valgt`} icon={<SlidersHorizontal/>} className={styles.metricPicker}>
            <Field className="max-w-sm">
              <FieldLabel htmlFor="metric-search">Søk etter måling</FieldLabel>
              <Input id="metric-search" type="search" value={metricSearch} onChange={event => setMetricSearch(event.target.value)}/>
            </Field>
            {metricSearch.trim() && visibleHistoryMetrics(metricOptions, [], metricSearch).length === 0 && <p className="subtle" role="status">Ingen målinger samsvarer med søket.</p>}
            <div className={styles.metricOptions}>
              {visibleMetrics.map(([key, metric]) => <label key={key}>
                <Checkbox checked={selected.includes(key)} onCheckedChange={checked => setSelection(checked ? [...selected, key] : selected.filter(value => value !== key))}/>
                {metric.label}{metric.unit ? ` (${metric.unit})` : ""}
              </label>)}
            </div>
          </SectionDisclosure>
          {panels.length > 0 ? <HistoryCharts dates={historyTrendDates(from, to)} panels={panels}/> : <p className="subtle">Velg en måling for å se utviklingen.</p>}
        </section> : <EmptyState title="Ingen målinger i dette tidsrommet">Velg en annen kilde eller et annet tidsrom.</EmptyState>)}
      </TabsContent>
      <TabsContent value="diary">
        <div className={styles.findDate}>
          <Field className="w-auto"><FieldLabel htmlFor="journal-register-date">Finn en dag</FieldLabel>
            <Input id="journal-register-date" type="date" max={today} value={registerDate ?? today} onChange={event => setRegisterDate(event.target.value)}/>
          </Field>
          <Button disabled={!validHistoryDate(registerDate ?? today, today)} onClick={() => router.push(`/history/${registerDate ?? today}?${context}`)}>Åpne dato</Button>
        </div>
        {resource.loading && <Loading/>}
        {resource.data && groups.length > 0 && !hasHistoryData(days) && <p role="status" className="subtle">
          {source === "all" ? "Ingen registrerte opplysninger i dette tidsrommet." : "Ingen registrerte opplysninger fra denne kilden i tidsrommet."} Du kan fortsatt åpne datoene.
        </p>}
        {resource.data && (groups.length > 0 ? <div className="grid min-w-0 gap-4">
          {groups.map(group => <DiaryDateCard key={group.date} date={group.date} day={group.day} night={group.night} href={`/history/${group.date}?${context}`}/>)}
        </div> : <EmptyState title="Ingen dager å vise">Velg et annet tidsrom eller registrer en tidligere dag.</EmptyState>)}
      </TabsContent>
    </Tabs>
  </>;
}
