"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { HealthAgentProposal } from "@/contracts/agent-tools";
import { Button } from "@/components/ui/button";
import { ErrorState, Panel, timeLabel } from "@/components/common";
import { useAgentActivityVersion } from "@/components/webmcp-provider";
import { useResource } from "@/hooks/use-resource";
import { api, RequestError } from "@/lib/api-client";

export function HealthAgentProposals({ onSaved }: { onSaved: () => void }) {
  const version = useAgentActivityVersion();
  const reviewEnabled = version !== null;
  const resource = useResource<HealthAgentProposal[]>(reviewEnabled ? "agent-tools/health-proposals" : null);
  const { reload } = resource;
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (version) reload(); }, [reload, version]);
  useEffect(() => {
    if (!reviewEnabled) return;
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload, reviewEnabled]);

  async function resolve(id: string, action: "approve" | "reject") {
    setError(null);
    setPendingId(id);
    try {
      await api(`agent-tools/health-proposals/${id}/${action}`, { method: "POST" });
      if (action === "approve") onSaved();
      toast.success(action === "approve" ? "Forslaget er godkjent og lagret." : "Forslaget er avvist.");
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Kunne ikke behandle forslaget.");
      if (err instanceof RequestError && err.status === 404) reload();
    } finally {
      setPendingId(null);
    }
  }

  if (!reviewEnabled || (!resource.data?.length && !resource.error && !error)) return null;
  return <section id="agentforslag" aria-label="Forslag fra agenten" className="scroll-mt-6">
    <Panel headingLevel={2} title="Forslag fra agenten" description="Kontroller opplysningene før du godkjenner.">
      <div className="stack">
        {resource.error && <ErrorState message={resource.error} retry={reload}/>}
        {error && <ErrorState message={error}/>}
        {resource.data?.map(proposal => <article key={proposal.id} className="grid min-w-0 gap-4 border-t border-border pt-4">
          <div>
            <h3 className="font-semibold break-words">{proposal.title}</h3>
            <p className="subtle">Utløper <time dateTime={proposal.expiresAt}>{timeLabel(proposal.expiresAt)}</time></p>
          </div>
          <dl className="grid min-w-0 gap-3">
            {proposal.fields.map(({ label, before, after }, index) => <div key={`${label}-${index}`} className="grid min-w-0 gap-1">
              <dt className="font-medium">{label}</dt>
              <dd className="grid min-w-0 gap-2 sm:grid-cols-2">
                <div><span className="subtle">Før</span><p className="whitespace-pre-wrap wrap-anywhere">{before}</p></div>
                <div><span className="subtle">Forslag</span><p className="whitespace-pre-wrap wrap-anywhere">{after}</p></div>
              </dd>
            </div>)}
          </dl>
          {!proposal.canApprove && <p className="subtle">Åpne LifeHint i et privat nettleservindu og logg inn der for å godkjenne.</p>}
          <div className="wrap">
            {proposal.canApprove && <Button disabled={pendingId !== null} onClick={() => void resolve(proposal.id, "approve")}>Godkjenn og lagre</Button>}
            <Button variant="outline" disabled={pendingId !== null} onClick={() => void resolve(proposal.id, "reject")}>Avvis forslag</Button>
          </div>
        </article>)}
      </div>
    </Panel>
  </section>;
}
