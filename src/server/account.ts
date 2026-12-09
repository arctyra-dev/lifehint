import "server-only";
import { getAdminAuth,getDb } from "./db";

const exportTables=["profiles","daily_entries","entry_revisions","source_revisions","factor_logs","symptom_logs","places","place_versions","stays","daily_metrics","sleep_sessions","activities","workout_programs","workout_program_positions","workout_templates","workout_versions","workout_program_versions","workout_program_version_members","workout_executions","activity_workout_links","clinical_records","lab_result_groups","health_events","symptom_definitions","captures","capture_items","ai_runs","raw_records","insight_snapshots","weather_snapshots","weather_links","import_runs","provenance","consent_events"];
export async function exportAccount(userId:string){return getDb().begin(async tx=>{await tx`set transaction isolation level repeatable read`;const data:Record<string,unknown>={format:"lifehint-private-export-v1",exportedAt:new Date().toISOString()};for(const table of exportTables)data[table]=await tx`select * from ${tx("public."+table)} where user_id=${userId}`;data.connections=await tx`select id,provider,status,generation,last_synced_at,expires_at from private.connections where user_id=${userId}`;data.budget=await tx`select * from private.budget_months where user_id=${userId}`;data.budgetReservations=await tx`select * from private.budget_reservations where user_id=${userId}`;data.jobs=await tx`select id,kind,status,payload,progress,message,created_at,updated_at from private.jobs where user_id=${userId}`;data.healthEventRequests=await tx`select * from private.health_event_requests where user_id=${userId}`;data.requestReceipts=await tx`select * from private.request_receipts where user_id=${userId}`;data.retiredClinicalSources=await tx`select source_provider,external_id,retired_at from private.clinical_source_retirements where user_id=${userId}`;data.webmcpPreference=await tx`select access,training_access,health_access,updated_at from private.webmcp_preferences where user_id=${userId}`;data.webmcpHealthReviews=await tx`select id,created_at,resolved_at,expires_at,outcome from private.webmcp_health_proposals where user_id=${userId}`;data.webmcpGrants=await tx`select access,created_at,expires_at,revoked_at from private.webmcp_grants where user_id=${userId}`;data.webmcpActivity=await tx`select tool,date::text,kind,revision,created_at from private.webmcp_activity where user_id=${userId} and created_at>=now()-interval '30 days'`;data.temporaryAudio=await tx`select id,capture_id,mime_type,encode(bytes,'base64') as base64,expires_at from private.capture_audio where user_id=${userId}`;return data;});}
export async function deleteAccount(userId:string){
  // Invalidate before deleting Auth. All worker commits lock this same profile first.
  await getDb().begin(async tx=>{
    await tx`update public.profiles set account_generation=account_generation+1 where user_id=${userId}`;
    const connections=await tx`select vault_secret_id from private.connections where user_id=${userId} for update`;
    for(const c of connections)if(c.vault_secret_id)await tx`delete from vault.secrets where id=${c.vault_secret_id}`;
    const jobs=await tx`select message_id from private.jobs where user_id=${userId} for update`;
    for(const j of jobs)if(j.message_id)await tx`select pgmq.delete('lifehint_jobs'::text,${j.message_id}::bigint)`;
    await tx`delete from auth.sessions where user_id=${userId}`;
    await tx`delete from public.profiles where user_id=${userId}`;
  });
  const {error}=await getAdminAuth().auth.admin.deleteUser(userId);
  if(error)throw new Error("AUTH_DELETE_FAILED");
}
