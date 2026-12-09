import "server-only";
import { z } from "zod";
import { agentGrantLifetimeMinutes, agentTools, type AgentActivity, type AgentCall, type AgentGrant, type AgentToolName } from "@/contracts/agent-tools";
import { trainingAgentTools } from "@/contracts/agent-training-tools";
import { healthAgentTools } from "@/contracts/agent-health-tools";
import { insightAgentTools } from "@/contracts/agent-insight-tools";
import { DEFAULT_FACTORS, type DailyEntry, type SourceRef } from "@/contracts";
import { factorSuggestions } from "@/domain/factors";
import { reconciliationDataHash } from "@/lib/reconciliation-hash";
import { webMcpAvailable, type AuthenticatedSession } from "./auth";
import { getDb, withUser, type Transaction } from "./db";
import { getJob } from "./queue";
import { entryView, getHistory, saveEntryTx, undoEntryTx } from "./repository";
import { assertCalendarDate, assertLocalDate, HttpError } from "./validation";
import { readTrainingAgentTool, writeTrainingAgentTool } from "./agent-training-tools";
import { readHealthAgentTool, writeHealthAgentTool } from "./agent-health-tools";
import { registerHealthProposal } from "./agent-health-review";
import { readInsightAgentTool } from "./agent-insight-tools";
import { agentJobView, readSyncAgentTool, writeSyncAgentTool } from "./agent-sync-tools";
import { rememberJournalFactorMapping, resolveJournalFactorMappings } from "./agent-factor-mapping-tools";

export interface BrowserActor { userId: string; sessionId: string; timeZone: string }
const agentSource: SourceRef = { provider: "manual", label: "Registrert via WebMCP" };
export function browserAgentActor(request: Request, session: AuthenticatedSession): BrowserActor {
  if (!webMcpAvailable(new URL(request.url).hostname)) {
    throw new HttpError(404, "NOT_FOUND", "Agenttilgang er bare tilgjengelig i den lokale appen.");
  }
  if (request.method !== "GET" && request.headers.get("origin") !== new URL(request.url).origin) {
    throw new HttpError(403, "ORIGIN_REJECTED", "Forespørselen ble avvist.");
  }
  return { userId: session.user.id, sessionId: z.uuid().parse(session.claims.session_id), timeZone: session.profile.timeZone };
}

function listAgentTools() {
  return (Object.keys(agentTools) as AgentToolName[]).map(name => {
    const tool = agentTools[name];
    return {
      name, description: tool.description, inputSchema: z.toJSONSchema(tool.schema), readOnly: !tool.writes,
      ...("domain" in tool ? { domain: tool.domain } : {}),
    };
  });
}

export async function connectAgent(actor: BrowserActor): Promise<AgentGrant> {
  const grant = await getDb().begin(async tx => {
    await tx`select user_id from public.profiles where user_id=${actor.userId} for update`;
    const [session] = await tx`select id from auth.sessions where id=${actor.sessionId} and user_id=${actor.userId}`;
    if (!session) throw new HttpError(401, "UNAUTHENTICATED", "Logg inn for å fortsette.");

    await tx`delete from private.webmcp_health_proposals
      where user_id=${actor.userId} and outcome is null and expires_at<=now()`;
    await tx`delete from private.webmcp_grants g where g.user_id=${actor.userId}
      and g.expires_at < now() - interval '30 days'
      and (g.revoked_at is not null or not exists (select 1 from auth.sessions s where s.user_id=g.user_id and s.id=g.session_id))`;
    await tx`update private.webmcp_grants set revoked_at=now()
      where user_id=${actor.userId} and session_id=${actor.sessionId} and access='read' and revoked_at is null`;
    const [activeGrant] = await tx`insert into private.webmcp_grants (user_id,session_id,access,expires_at)
      values (${actor.userId},${actor.sessionId},'journal',now()+${agentGrantLifetimeMinutes}*interval '1 minute')
      on conflict (user_id,session_id) where revoked_at is null do update set expires_at=excluded.expires_at
      returning id,expires_at`;
    return activeGrant;
  });
  return { id: grant.id, expiresAt: grant.expires_at.toISOString(), tools: listAgentTools() };
}

export async function agentActivity(actor: BrowserActor): Promise<AgentActivity[]> {
  const rows = await getDb()`select id,tool,created_at,date::text from private.webmcp_activity
    where user_id=${actor.userId} and created_at>=now()-interval '30 days' order by created_at desc,id desc limit 20`;
  return rows.map(row => ({
    id: row.id, tool: row.tool, label: agentTools[row.tool as AgentToolName]?.label ?? "Agenthandling",
    date: row.date, createdAt: row.created_at.toISOString(),
  }));
}

async function requireGrant(actor: BrowserActor, call: AgentCall, tx?: Transaction) {
  const db = tx ?? getDb();
  const lock = tx ? db`for update of g` : db``;
  const [row] = await db`select g.id from private.webmcp_grants g
    join auth.sessions s on s.id=g.session_id and s.user_id=g.user_id
    where g.id=${call.grantId} and g.user_id=${actor.userId} and g.session_id=${actor.sessionId}
      and g.access='journal' and g.revoked_at is null and g.expires_at>clock_timestamp()
      ${lock}`;
  if (!row) throw new HttpError(403, "AGENT_GRANT_INACTIVE", "Agenttilgangen er avsluttet eller utløpt.");
}

function receipt(entry: Pick<DailyEntry, "id" | "revision" | "date" | "kind">) {
  return { entryId: entry.id, revision: entry.revision, date: entry.date, kind: entry.kind };
}

async function writeJournal(actor: BrowserActor, call: AgentCall, signal: AbortSignal) {
  const operation = call.name === "save_journal_entry"
    ? { mode: "save" as const, fields: agentTools.save_journal_entry.schema.parse(call.input) }
    : { mode: "undo" as const, fields: agentTools.undo_journal_change.schema.parse(call.input) };
  const { requestId } = operation.fields;
  const hash = reconciliationDataHash({ tool: call.name, input: operation.fields });
  return getDb().begin(async tx => {
    await tx`select user_id from public.profiles where user_id=${actor.userId} for update`;
    await requireGrant(actor, call, tx);
    signal.throwIfAborted();
    const [replay] = await tx`select grant_id,input_hash,entry_id,revision,date::text,kind from private.webmcp_activity
      where user_id=${actor.userId} and request_id=${requestId}`;
    const conflict = () => new HttpError(409, "REQUEST_ID_REUSED", "Forespørsels-ID er allerede brukt.");
    if (replay) {
      if (replay.grant_id !== call.grantId || replay.input_hash !== hash) throw conflict();
      return { entryId: replay.entry_id, revision: replay.revision, date: replay.date, kind: replay.kind };
    }
    const [existingRequest] = await tx`select id from public.entry_revisions where user_id=${actor.userId} and request_id=${requestId}`;
    if (existingRequest) throw conflict();
    let entry: DailyEntry | undefined;
    if (operation.mode === "save") {
      const change = operation.fields;
      const [row] = await tx`select * from public.daily_entries
        where user_id=${actor.userId} and date=${change.date} and kind=${change.kind}`;
      const current = row ? entryView(row) : null;
      entry = await saveEntryTx(tx, actor.userId, {
        date: change.date, kind: change.kind, expectedRevision: change.expectedRevision, requestId,
        note: change.note ?? current?.note ?? "",
        energy: change.kind === "day" ? change.rating ?? current?.energy : current?.energy,
        quality: change.kind === "night" ? change.rating ?? current?.quality : current?.quality,
        sleepingArrangement: change.sleepingArrangement === undefined ? current?.sleepingArrangement : change.sleepingArrangement,
        factors: change.factors ?? current?.factors ?? [], symptoms: change.symptoms ?? current?.symptoms ?? [], placeId: current?.placeId,
        placeVersionId: current?.placeVersionId, rememberedLater: current?.rememberedLater ?? false,
      }, undefined, agentSource);
    } else {
      const input = operation.fields;
      const [target] = await tx`select id from private.webmcp_activity where user_id=${actor.userId} and grant_id=${call.grantId}
        and tool='save_journal_entry' and entry_id=${input.entryId} and revision=${input.revision}`;
      if (!target) throw new HttpError(404, "NOT_FOUND", "Agenten kan bare angre egne lagringer fra denne økten.");
      entry = await undoEntryTx(tx, actor.userId, input.entryId, input.revision, requestId, agentSource);
    }
    if (!entry) throw conflict();
    await tx`insert into private.webmcp_activity (user_id,grant_id,tool,request_id,input_hash,entry_id,revision,date,kind)
      values (${actor.userId},${call.grantId},${call.name},${requestId},${hash},${entry.id},${entry.revision},${entry.date},${entry.kind})`;
    return receipt(entry);
  });
}

interface JournalReadRow {
  id: string; revision: number; note: string; energy: number | null; quality: number | null;
  factors: DailyEntry["factors"]; symptoms: DailyEntry["symptoms"];
  sleeping_arrangement: DailyEntry["sleepingArrangement"]; local_time_zone: string; source: SourceRef; updated_at: Date;
}

function journalReadView(date: string, kind: "day" | "night", row: JournalReadRow | undefined) {
  return { date, kind, entry: row ? {
    entryId: row.id, revision: row.revision, note: row.note, rating: kind === "day" ? row.energy : row.quality,
    factors: row.factors, symptoms: row.symptoms, sleepingArrangement: kind === "night" ? row.sleeping_arrangement ?? null : null,
    timeZone: row.local_time_zone, source: row.source.label ?? row.source.provider, updatedAt: row.updated_at.toISOString(),
  } : null };
}

async function readAgentTool(actor: BrowserActor, call: AgentCall, signal: AbortSignal) {
  if (Object.hasOwn(trainingAgentTools, call.name)) {
    return readTrainingAgentTool(actor.userId, call.name as keyof typeof trainingAgentTools, call.input);
  }
  if (Object.hasOwn(healthAgentTools, call.name)) {
    return readHealthAgentTool(actor.userId, call.name as keyof typeof healthAgentTools, call.input, actor.timeZone);
  }
  if (Object.hasOwn(insightAgentTools, call.name)) {
    return readInsightAgentTool(actor.userId, actor.timeZone, call.name as keyof typeof insightAgentTools, call.input);
  }
  switch (call.name) {
    case "list_journal_factors": {
      const { kind } = agentTools.list_journal_factors.schema.parse(call.input);
      return { factors: kind ? factorSuggestions(kind) : DEFAULT_FACTORS };
    }
    case "resolve_journal_factor_mappings":
      return resolveJournalFactorMappings(actor.userId, call.input);
    case "get_journal_entries": {
      const { entries } = agentTools.get_journal_entries.schema.parse(call.input);
      for (const { date } of entries) assertCalendarDate(date);
      const rows = await getDb()<(JournalReadRow & { date: string; kind: "day" | "night" })[]>`select e.id,e.date::text,e.kind,e.revision,e.note,e.energy,e.quality,e.factors,e.symptoms,e.sleeping_arrangement,e.local_time_zone,e.source,e.updated_at
        from public.daily_entries e
        join jsonb_to_recordset(${getDb().json(entries)}::jsonb) as requested(date date,kind text)
          on e.date=requested.date and e.kind=requested.kind
        where e.user_id=${actor.userId}`;
      const byTarget = new Map(rows.map(row => [row.date + ':' + row.kind, row]));
      return { entries: entries.map(({ date, kind }) => {
        const row = byTarget.get(date + ':' + kind);
        assertLocalDate(date, row?.local_time_zone ?? actor.timeZone);
        return journalReadView(date, kind, row);
      }) };
    }
    case "get_day": {
      const { date, kind } = agentTools.get_day.schema.parse(call.input);
      assertCalendarDate(date);
      const [row] = await getDb()<JournalReadRow[]>`select id,revision,note,energy,quality,factors,symptoms,sleeping_arrangement,local_time_zone,source,updated_at from public.daily_entries
        where user_id=${actor.userId} and date=${date} and kind=${kind}`;
      assertLocalDate(date, row?.local_time_zone ?? actor.timeZone);
      return journalReadView(date, kind, row);
    }
    case "get_metric_trends": {
      const { from, to, source, code } = agentTools.get_metric_trends.schema.parse(call.input);
      assertLocalDate(from, actor.timeZone);
      assertLocalDate(to, actor.timeZone);
      if (to < from || Date.parse(to) - Date.parse(from) > 29 * 86_400_000) {
        throw new HttpError(400, "INVALID_RANGE", "Velg opptil 30 datoer.");
      }
      const days = await getHistory(actor.userId, from, to, signal, { source: source ?? null });
      return { days: days.map(({ date, kind, metrics, garminHrv }) => ({
        date, kind, metrics: metrics.filter(metric => !code || metric.code === code).map(({ code, label, value, unit, source }) => ({
          code, label, value, unit, source: source.provider, importedAt: source.importedAt, knownAt: source.knownAt,
        })),
        ...(garminHrv && (!code || code === "hrv_7day") ? { garminHrv } : {}),
      })) };
    }
    case "get_job": {
      const { jobId } = agentTools.get_job.schema.parse(call.input);
      return agentJobView(await getJob(actor.userId, jobId));
    }
    case "get_sync_status": return readSyncAgentTool(actor.userId, call.input);
    default: throw new HttpError(400, "INVALID_INPUT", "Ugyldig agentverktøy.");
  }
}

function writeDomain(actor: BrowserActor, call: AgentCall, signal: AbortSignal) {
  const { requestId } = z.object({ requestId: z.uuid() }).parse(call.input);
  const hash = reconciliationDataHash({ tool: call.name, input: call.input });
  return withUser(actor.userId, async tx => {
    await tx`select user_id from public.profiles where user_id=${actor.userId} for update`;
    await requireGrant(actor, call, tx);
    signal.throwIfAborted();
    const [replay] = await tx`select grant_id,input_hash,result from private.webmcp_activity
      where user_id=${actor.userId} and request_id=${requestId}`;
    if (replay) {
      if (replay.grant_id !== call.grantId || replay.input_hash !== hash || !replay.result) {
        throw new HttpError(409, "REQUEST_ID_REUSED", "Forespørsels-ID er allerede brukt.");
      }
      return replay.result as { status: "completed" | "needs_review" | "queued"; data: Record<string, unknown> };
    }
    let result;
    if (call.name === "propose_health_record_change" || call.name === "propose_health_event_change") {
      result = await registerHealthProposal(tx, actor, call.grantId, call.name, call.input);
    } else if (call.name === "start_sync") {
      result = await writeSyncAgentTool(tx, actor.userId, call.input);
    } else if (call.name === "remember_journal_factor_mapping") {
      result = await rememberJournalFactorMapping(tx, actor.userId, call.input);
    } else if (Object.hasOwn(trainingAgentTools, call.name)) {
      result = await writeTrainingAgentTool(tx, actor.userId, call.name as keyof typeof trainingAgentTools, call.input);
    } else {
      result = await writeHealthAgentTool(tx, actor.userId, call.name as keyof typeof healthAgentTools, call.input);
    }
    await tx`insert into private.webmcp_activity (user_id,grant_id,tool,request_id,input_hash,result)
      values (${actor.userId},${call.grantId},${call.name},${requestId},${hash},${tx.json(result as never)})`;
    return result;
  });
}

export async function runAgentTool(actor: BrowserActor, call: AgentCall, signal: AbortSignal) {
  await requireGrant(actor, call);
  signal.throwIfAborted();
  if (call.name === "save_journal_entries") {
    // Validate the whole request before the first independently committed write.
    const input = agentTools.save_journal_entries.schema.parse(call.input);
    const entries = [];
    for (const change of input.entries) {
      signal.throwIfAborted();
      try {
        const saved = await writeJournal(actor, { ...call, name: "save_journal_entry", input: change }, signal);
        entries.push({ status: "completed" as const, ...saved });
      } catch (error) {
        signal.throwIfAborted();
        if (!(error instanceof HttpError) || !["REVISION_CONFLICT", "REQUEST_ID_REUSED", "INVALID_DATE", "FUTURE_DATE", "INVALID_TIME_ZONE", "INVALID_PLACE", "INVALID_PLACE_VERSION", "NOT_FOUND"].includes(error.code)) throw error;
        entries.push({ status: "error" as const, date: change.date, kind: change.kind, error: { code: error.code, message: error.message } });
      }
    }
    return { status: "completed", data: { entries } };
  }
  if (call.name === "save_journal_entry" || call.name === "undo_journal_change") {
    return { status: "completed", data: await writeJournal(actor, call, signal) };
  }
  if (agentTools[call.name].writes) return writeDomain(actor, call, signal);
  const data = await readAgentTool(actor, call, signal);
  signal.throwIfAborted();
  await getDb().begin(async tx => {
    await requireGrant(actor, call, tx);
    await tx`insert into private.webmcp_activity (user_id,grant_id,tool) values (${actor.userId},${call.grantId},${call.name})`;
  });
  return { status: "completed", data };
}
