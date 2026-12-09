"use client";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Loading, PageHeading } from "@/components/common";
import { InsightView } from "@/components/data-views";
import { EveningInsightCards } from "@/components/evening-insight-cards";
import type { EveningInsights } from "@/domain/evening-insights";
import { localDate, shiftDate, useResource, formatDate } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";
import { api } from "@/lib/api-client";
import type { Insight, InsightListItem, InsightListPage, JobView } from "@/contracts";

function HistoricalDetail({ id }: { id: string }) { const r = useResource<Insight>(`insights/${id}`); return <>{r.loading && <Loading/>}{r.error && <ErrorState message={r.error} retry={r.reload}/>} {r.data && <InsightView insight={r.data}/>}</>; }
function InsightHistory({ id }: { id: string }) {
  const [cursor, setCursor] = useState<string | null>(null);
  const resource = useResource<InsightListPage>(`insights/${id}/versions${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`);
  const [selected, setSelected] = useState<string | null>(null);
  return <div className="stack">{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>} {resource.data?.insights.map(item => <div key={item.id} className="insight-history"><Button variant="outline" size="sm" aria-expanded={selected === item.id} onClick={() => setSelected(selected === item.id ? null : item.id)}>{item.title} (versjon {item.version})</Button>{selected === item.id && <HistoricalDetail id={item.id}/>}</div>)}{resource.data?.nextCursor && <Button variant="outline" onClick={() => { setSelected(null); setCursor(resource.data!.nextCursor); }}>Flere tidligere vurderinger</Button>}</div>;
}
function InsightDetail({ id }: { id: string }) {
  const detail = useResource<Insight>(`insights/${id}`);
  const [historyOpen, setHistoryOpen] = useState(false);
  return <div className="stack">{detail.loading && <Loading/>}{detail.error && <ErrorState message={detail.error} retry={detail.reload}/>} {detail.data && <InsightView insight={detail.data}/>}
    <Button variant="ghost" size="sm" className="self-start" aria-expanded={historyOpen} onClick={() => setHistoryOpen(v => !v)}>Tidligere vurderinger for datoen</Button>{historyOpen && <InsightHistory id={id}/>}</div>;
}
function InsightRow({ insight, featured }: { insight: InsightListItem; featured: boolean }) {
  const [open, setOpen] = useState(false);
  return <article className={featured ? "insight-row insight-featured" : "insight-row"}><p className="subtle">{formatDate(insight.date)}</p><h2>{insight.title}</h2><p className="prose-note">{insight.text}</p><Button className="self-start" variant="outline" size="sm" aria-expanded={open} onClick={() => setOpen(v => !v)}>{open ? "Lukk vurderingen" : "Åpne vurderingen"}</Button>{open && <InsightDetail id={insight.id}/>}</article>;
}
export default function Insights() {
  const { session } = useSession(); const date = localDate(session?.profile?.timeZone);
  const [cursor, setCursor] = useState<string | null>(null);
  const patterns = useResource<EveningInsights>("insight-patterns");
  const resource = useResource<InsightListPage>(`insights?from=${shiftDate(date, -89)}&to=${date}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
  const featuredId = cursor ? undefined : resource.data?.insights.find(item => !item.superseded && item.category === "observation")?.id;
  const [pending, setPending] = useState(false);
  async function recalculate() { patterns.reload(); setPending(true); try { const job = await api<JobView>("insights", { method: "POST", body: JSON.stringify({ date }) }); toast.success(job.message ?? "Ny beregning venter på tur. Oppdater visningen om litt."); resource.reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Kunne ikke starte beregningen. Prøv igjen."); } finally { setPending(false); } }
  return <>
    <PageHeading title="Innsikt" description="Observasjoner og mulige sammenhenger fra dagene dine." action={<Button variant="outline" onClick={recalculate} disabled={pending}><RefreshCw data-icon="inline-start"/>{pending ? "Starter …" : "Beregn på nytt"}</Button>}/>
    {patterns.loading && <Loading />}
    {patterns.error && <ErrorState message={`Kunne ikke hente sammenligningene. ${patterns.error}`} retry={patterns.reload} />}
    {patterns.data && <EveningInsightCards data={patterns.data} />}
    {resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>} {resource.data && <>{resource.data.insights.length ? resource.data.insights.map(i => <InsightRow key={i.id} insight={i} featured={i.id === featuredId}/>) : <EmptyState title="Ingen daterte vurderinger ennå">Registrer dagene dine eller hent målinger fra Garmin. Daterte vurderinger trenger minst 21 målinger fra de foregående 42 dagene.</EmptyState>}<div className="wrap">{cursor && <Button variant="ghost" onClick={() => setCursor(null)}>Til nyeste</Button>}{resource.data.nextCursor && <Button variant="outline" onClick={() => setCursor(resource.data!.nextCursor)}>Vis eldre vurderinger</Button>}</div></>}
  </>;
}
