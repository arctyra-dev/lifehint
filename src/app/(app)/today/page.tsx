"use client";
import Link from "next/link";
import { Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, Loading, PageHeading, Panel, timeLabel } from "@/components/common";
import { Activities, InsightView, MetricCards, SleepView, Weather } from "@/components/data-views";
import { useResource, localDate, formatDate } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";
import { api } from "@/lib/api-client";
import type { DashboardView, JobView } from "@/contracts";
import { toast } from "sonner";

export default function Today() {
  const { session } = useSession(); const date = localDate(session?.profile?.timeZone); const { data, error, loading, reload } = useResource<DashboardView>(`dashboard?date=${date}`);
  async function sync() { try { const job = await api<JobView>("sync", { method: "POST", body: JSON.stringify({}) }); toast.success(job.message ?? "Synkronisering er satt i kø."); reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Synkronisering feilet."); } }
  return <><PageHeading title="I dag" description={formatDate(date)} action={<Button variant="outline" size="sm" onClick={reload}><RefreshCw data-icon="inline-start"/>Oppdater</Button>}/>{loading && <Loading/>}{error && <ErrorState message={error} retry={reload}/>} {data && <><div className="row"><h2 className="text-lg font-semibold">Hei{data.profile.displayName ? `, ${data.profile.displayName}` : ""}</h2><Button asChild><Link href="/register"><Plus data-icon="inline-start"/>Registrer dagen</Link></Button></div><Panel title="Dagens vurdering" description="Søvn, målinger og dine egne registreringer i sammenheng.">{data.insight ? <InsightView insight={data.insight}/> : <EmptyState title="Vi trenger litt mer grunnlag">Vurderinger vises når det finnes tilstrekkelige opplysninger. Du kan begynne med en egenregistrering.</EmptyState>}</Panel><MetricCards metrics={data.metrics}/><div className="two-columns"><div className="stack"><Panel title="Natten til i dag"><SleepView sleep={data.sleep}/></Panel><Panel title="Aktivitet"><Activities activities={data.activities}/></Panel></div><div className="stack"><Panel title="Vær og omgivelser"><Weather weather={data.weather}/></Panel><Panel title="Data og tilkoblinger"><div className="stack">{data.connections.length ? data.connections.map((connection) => <div key={connection.id}><div className="row"><strong className="capitalize">{connection.provider}</strong><Badge variant={connection.status === "connected" ? "secondary" : "outline"}>{connection.status === "connected" ? "Tilkoblet" : connection.status === "expired" ? "Utløpt" : connection.status === "error" ? "Feil" : "Ikke tilkoblet"}</Badge></div><p className="subtle mt-2">{timeLabel(connection.lastSyncedAt)}</p>{connection.error && <p className="subtle">{connection.error}</p>}</div>) : <p className="subtle">Ingen kilder er koblet til.</p>}{data.jobs.map((job) => <p key={job.id} className="subtle">{job.message ?? job.kind} · {job.status} · {job.progress} %</p>)}<div className="wrap"><Button variant="outline" size="sm" onClick={sync}>Synkroniser</Button><Button variant="ghost" size="sm" asChild><Link href="/me">Administrer kilder</Link></Button></div></div></Panel></div></div></>}</>;
}
