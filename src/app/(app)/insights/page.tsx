"use client";
import { useState } from "react";
import { toast } from "sonner";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Loading, PageHeading, Panel } from "@/components/common";
import { InsightView } from "@/components/data-views";
import { localDate, shiftDate, useResource, formatDate } from "@/hooks/use-resource";
import { useSession } from "@/components/providers";
import { api } from "@/lib/api-client";
import type { Insight, JobView } from "@/contracts";
export default function Insights() {
  const { session } = useSession(); const date = localDate(session?.profile?.timeZone); const { data, loading, error, reload } = useResource<{ insights: Insight[] }>(`insights?from=${shiftDate(date, -89)}&to=${date}`); const [pending, setPending] = useState(false);
  async function recalculate() { setPending(true); try { const job = await api<JobView>("insights", { method: "POST", body: JSON.stringify({ date }) }); toast.success(job.message ?? "Ny beregning venter på tur. Oppdater siden om litt for å se resultatet."); reload(); } catch (e) { toast.error(e instanceof Error ? e.message : "Kunne ikke starte beregningen. Prøv igjen."); } finally { setPending(false); } }
  return <><PageHeading title="Innsikt" description="Observasjoner og mulige sammenhenger fra dine egne data." action={<Button variant="outline" onClick={recalculate} disabled={pending}><RefreshCw data-icon="inline-start"/>{pending ? "Starter beregning …" : "Beregn på nytt"}</Button>}/>{loading && <Loading/>}{error && <ErrorState message={error} retry={reload}/>} {data && (data.insights.length ? data.insights.map((insight) => <Panel key={insight.id} title={formatDate(insight.date)} description={`Versjon ${insight.version}`}><InsightView insight={insight}/></Panel>) : <Panel title="Innsikt over tid"><EmptyState title="Ingen vurderinger ennå">Registrer dagene dine eller hent målinger fra Garmin for å bygge et sammenligningsgrunnlag. Hver sammenligning trenger minst 21 gyldige målinger fra de foregående 42 dagene. Dager uten målinger holdes utenfor.</EmptyState></Panel>)}</>;
}
