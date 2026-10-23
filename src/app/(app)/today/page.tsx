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

const jobStatusLabel: Record<JobView["status"], string> = {
  queued: "Venter på tur",
  running: "Pågår",
  succeeded: "Fullført",
  failed: "Kunne ikke fullføres",
  cancelled: "Avbrutt",
};
const jobKindLabel: Record<string, string> = {
  sync_garmin: "Henting fra Garmin",
  sync_weather: "Henting av vær",
  insights: "Beregning av innsikt",
  capture: "Behandling av registrering",
  cleanup: "Opprydding i midlertidige data",
};

export default function Today() {
  const { session } = useSession(); const date = localDate(session?.profile?.timeZone); const { data, error, loading, reload } = useResource<DashboardView>(`dashboard?date=${date}`);
  async function sync() { try { const job = await api<JobView>("sync", { method: "POST", body: JSON.stringify({}) }); toast.success(job.message ?? "Henting fra Garmin venter på tur."); reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Kunne ikke hente fra Garmin. Prøv igjen."); } }
  return <><PageHeading title="I dag" description={formatDate(date)} action={<Button variant="outline" size="sm" onClick={reload}><RefreshCw data-icon="inline-start"/>Oppdater visningen</Button>}/>{loading && <Loading/>}{error && <ErrorState message={error} retry={reload}/>} {data && <><div className="row"><h2 className="text-lg font-semibold">Hei{data.profile.displayName ? `, ${data.profile.displayName}` : ""}</h2><Button asChild><Link href="/register"><Plus data-icon="inline-start"/>Registrer dagen</Link></Button></div><Panel title="Dagens vurdering" description="Søvn, målinger og dine egne registreringer i sammenheng.">{data.insight ? <InsightView insight={data.insight}/> : <EmptyState title="Vi trenger litt mer grunnlag">Her vil du se vurderinger av søvn, målinger og egne registreringer. Begynn med å registrere hvordan dagen har vært.</EmptyState>}</Panel><MetricCards metrics={data.metrics}/><div className="two-columns"><div className="stack"><Panel title="Natten til i dag"><SleepView sleep={data.sleep}/></Panel><Panel title="Aktivitet"><Activities activities={data.activities}/></Panel></div><div className="stack"><Panel title="Vær og omgivelser"><Weather weather={data.weather} moon={data.moon}/></Panel><Panel title="Data og tilkoblinger"><div className="stack">{data.connections.length ? data.connections.map((connection) => <div key={connection.id}><div className="row"><strong className="capitalize">{connection.provider}</strong><Badge variant={connection.status === "connected" ? "secondary" : "outline"}>{connection.status === "connected" ? "Tilkoblet" : connection.status === "expired" ? "Utløpt" : connection.status === "error" ? "Trenger oppfølging" : "Ikke tilkoblet"}</Badge></div><p className="subtle mt-2">{connection.lastSyncedAt ? `Sist hentet: ${timeLabel(connection.lastSyncedAt)}` : "Ingen data hentet ennå"}</p>{connection.error && <p className="subtle">{connection.error}</p>}</div>) : <p className="subtle">Koble til Garmin under Meg for å hente målinger og aktiviteter.</p>}{data.jobs.map((job) => <p key={job.id} className="subtle">{jobKindLabel[job.kind] ?? "Oppdatering"} · {jobStatusLabel[job.status]}{job.status === "running" && ` · ${job.progress} %`}{job.message && <><br/>{job.message}</>}</p>)}<div className="wrap"><Button variant="outline" size="sm" onClick={sync}>Hent fra Garmin</Button><Button variant="ghost" size="sm" asChild><Link href="/me">Se tilkoblinger</Link></Button></div></div></Panel></div></div></>}</>;
}
