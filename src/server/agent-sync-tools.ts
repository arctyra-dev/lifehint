import "server-only";
import type { JobView } from "@/contracts";
import { syncAgentTools } from "@/contracts/agent-sync-tools";
import { getDb, type Transaction } from "./db";
import { enqueueJobTx, jobView } from "./queue";
import { HttpError } from "./validation";
import { enqueueWeatherSyncTx } from "./weather-jobs";

export function agentJobView({ id, kind, status, progress, updatedAt }: JobView) {
  return { id, kind, status, progress, updatedAt };
}

export async function readSyncAgentTool(userId: string, input: unknown) {
  const { provider } = syncAgentTools.get_sync_status.schema.parse(input);
  const db = getDb();
  const garmin = provider === "garmin";
  const kind = garmin ? "sync_garmin" : "sync_weather";
  const [[profile], [latestJob], [freshness]] = await Promise.all([
    db`select p.is_demo,c.status,c.last_synced_at from public.profiles p
      left join private.connections c on c.user_id=p.user_id and c.provider='garmin'
      where p.user_id=${userId}`,
    db`select j.id,j.kind,j.status,j.progress,j.created_at,j.updated_at,
        count(*) filter (where j.status in ('queued','running')) over ()::int as pending,
        max(j.updated_at) filter (where j.status='succeeded') over () as last_success
      from private.jobs j join public.profiles p on p.user_id=j.user_id
      where j.user_id=${userId} and j.kind=${kind} and j.account_generation=p.account_generation
        and (${!garmin} or exists (
          select 1 from private.connections c where c.user_id=j.user_id and c.provider='garmin'
            and c.generation=j.connection_generation
        ))
      order by (j.status in ('queued','running')) desc,j.created_at desc,j.id desc limit 1`,
    garmin
      ? db`select greatest(
          (select max(date) from public.daily_metrics where user_id=${userId} and source_provider='garmin'),
          (select max(night_date) from public.sleep_sessions where user_id=${userId} and source_provider='garmin'),
          (select max((start_at at time zone local_time_zone)::date) from public.activities
            where user_id=${userId} and source_provider='garmin')
        )::text as latest_date, null::text as latest_forecast_date`
      : db`select (max(date) filter (where data->>'type'='observed'))::text as latest_date,
          (max(date) filter (where data->>'type'='forecast'))::text as latest_forecast_date
          from public.weather_snapshots where user_id=${userId}`,
  ]);
  if (!profile) throw new HttpError(404, "ACCOUNT_MISSING", "Kontoen finnes ikke.");
  const lastSync = garmin ? profile.last_synced_at : latestJob?.last_success;
  return {
    provider,
    canSync: !profile.is_demo && (!garmin || profile.status === "connected"),
    connectionStatus: garmin ? profile.status ?? "disconnected" : null,
    lastSuccessfulSyncAt: lastSync?.toISOString() ?? null,
    latestDataDate: freshness.latest_date,
    ...(garmin ? {} : { latestForecastDate: freshness.latest_forecast_date }),
    pendingJobs: latestJob?.pending ?? 0,
    job: latestJob ? agentJobView(jobView(latestJob)) : null,
  };
}

export async function writeSyncAgentTool(tx: Transaction, userId: string, input: unknown) {
  const { provider } = syncAgentTools.start_sync.schema.parse(input);
  if (provider === "weather") {
    return { status: "queued" as const, data: agentJobView(await enqueueWeatherSyncTx(tx, userId)) };
  }
  const [profile] = await tx`select is_demo,time_zone,account_generation from public.profiles
    where user_id=${userId} for update`;
  if (!profile) throw new HttpError(404, "ACCOUNT_MISSING", "Kontoen finnes ikke.");
  if (profile.is_demo) throw new HttpError(403, "DEMO_PROVIDER_BLOCKED", "Demodata synkroniseres ikke med eksterne tjenester.");
  const [connection] = await tx`select status,generation from private.connections
    where user_id=${userId} and provider='garmin' for update`;
  if (connection?.status !== "connected") throw new HttpError(503, "PROVIDER_UNAVAILABLE", "Kilden er ikke tilkoblet.");
  const [pending] = await tx`select * from private.jobs where user_id=${userId} and kind='sync_garmin'
    and status in ('queued','running') and provider='garmin'
    and account_generation=${profile.account_generation} and connection_generation=${connection.generation}
    order by created_at desc,id desc limit 1`;
  const job = pending
    ? jobView(pending)
    : await enqueueJobTx(tx, userId, "sync_garmin", { timeZone: profile.time_zone }, undefined, "garmin");
  return { status: "queued" as const, data: agentJobView(job) };
}
