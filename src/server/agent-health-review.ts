import "server-only";
import type { HealthAgentProposal } from "@/contracts/agent-tools";
import { applyHealthAgentProposal, prepareHealthAgentProposal } from "./agent-health-tools";
import { requireRecentIdentity, type AuthenticatedSession } from "./auth";
import type { BrowserActor } from "./agent-tools";
import { getDb, withUser, type Transaction } from "./db";
import { HttpError } from "./validation";

const pending = () => new HttpError(404, "PROPOSAL_UNAVAILABLE", "Forslaget er utløpt, behandlet eller trukket tilbake.");

export async function registerHealthProposal(tx: Transaction, actor: BrowserActor, grantId: string, name: "propose_health_record_change" | "propose_health_event_change", input: unknown) {
  const { payload, preview } = await prepareHealthAgentProposal(tx, actor.userId, input, name);
  await tx`delete from private.webmcp_health_proposals p where p.user_id=${actor.userId}
    and ((p.outcome is null and p.expires_at<=now()) or p.created_at<now()-interval '30 days')`;
  const [proposal] = await tx`insert into private.webmcp_health_proposals(user_id,grant_id,payload,preview)
    values (${actor.userId},${grantId},${tx.json(payload as never)},${tx.json(preview as never)})
    returning id,expires_at`;
  return { status: "needs_review" as const, data: { proposalId: String(proposal.id), expiresAt: proposal.expires_at.toISOString(), href: "/health#agentforslag" } };
}

function recentlyAuthenticated(session: AuthenticatedSession) {
  try { requireRecentIdentity(session); return true; } catch (error) {
    if (error instanceof HttpError && error.code === "RECENT_AUTH_REQUIRED") return false;
    throw error;
  }
}

export async function listHealthProposals(actor: BrowserActor, session: AuthenticatedSession): Promise<HealthAgentProposal[]> {
  const rows = await getDb()`select p.id,p.preview,p.expires_at,(reviewer.created_at>=p.created_at and reviewer.id<>g.session_id) as separate_session
    from private.webmcp_health_proposals p
    join private.webmcp_grants g on g.user_id=p.user_id and g.id=p.grant_id
    join auth.sessions proposer on proposer.user_id=g.user_id and proposer.id=g.session_id
    join auth.sessions reviewer on reviewer.user_id=p.user_id and reviewer.id=${actor.sessionId}
    where p.user_id=${actor.userId} and p.outcome is null and p.expires_at>clock_timestamp()
      and g.revoked_at is null and g.expires_at>clock_timestamp()
    order by p.created_at desc,p.id desc limit 20`;
  const recent = recentlyAuthenticated(session);
  return rows.map(row => ({
    id: String(row.id), title: row.preview.title, fields: row.preview.fields,
    expiresAt: row.expires_at.toISOString(), canApprove: recent && row.separate_session,
  }));
}

export function approveHealthProposal(actor: BrowserActor, session: AuthenticatedSession, proposalId: string) {
  requireRecentIdentity(session);
  return withUser(actor.userId, async tx => {
    await tx`select user_id from public.profiles where user_id=${actor.userId} for update`;
    const [proposal] = await tx`select p.payload,(reviewer.created_at>=p.created_at and reviewer.id<>g.session_id) as separate_session
      from private.webmcp_health_proposals p
      join private.webmcp_grants g on g.user_id=p.user_id and g.id=p.grant_id
      join auth.sessions proposer on proposer.user_id=g.user_id and proposer.id=g.session_id
      join auth.sessions reviewer on reviewer.user_id=p.user_id and reviewer.id=${actor.sessionId}
      where p.user_id=${actor.userId} and p.id=${proposalId} and p.outcome is null and p.expires_at>clock_timestamp()
        and g.revoked_at is null and g.expires_at>clock_timestamp()
      for update of p,g`;
    if (!proposal) throw pending();
    if (!proposal.separate_session) {
      throw new HttpError(403, "SEPARATE_REVIEW_REQUIRED", "Logg inn i en annen nettleserøkt etter at forslaget ble opprettet.");
    }
    const data = await applyHealthAgentProposal(tx, actor.userId, proposal.payload, proposalId);
    await tx`update private.webmcp_health_proposals set outcome='approved',resolved_at=now(),payload=null,preview=null
      where user_id=${actor.userId} and id=${proposalId}`;
    return { approved: true, data };
  });
}

export async function rejectHealthProposal(actor: BrowserActor, proposalId: string) {
  const [row] = await getDb()`update private.webmcp_health_proposals set outcome='rejected',resolved_at=now(),payload=null,preview=null
    where user_id=${actor.userId} and id=${proposalId} and outcome is null and expires_at>clock_timestamp()
    returning id`;
  if (!row) throw pending();
  return { rejected: true };
}
