import "server-only";
import { eraseGarminWorkoutReferencesTx } from "./workouts";
import {eraseGarminExecutionReferencesTx} from './workout-executions';
import { testGarminKey } from "@/integrations/garmin";
import { getDb } from "./db";
import { connectionView } from "./repository";
import { HttpError } from "./validation";
import type { AuthenticatedSession } from "./auth";

export async function connectGarmin(session:AuthenticatedSession,apiKey:string){
  if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Demokontoen bruker bare syntetiske kilder.");
  const validated=await testGarminKey(apiKey);
  return getDb().begin(async tx=>{
    const [profile]=await tx`select user_id from public.profiles where user_id=${session.user.id} for update`;
    if(!profile)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
    const [old]=await tx`select * from private.connections where user_id=${session.user.id} and provider='garmin' for update`;
    if(old?.vault_secret_id)await tx`delete from vault.secrets where id=${old.vault_secret_id}`;
    const [secret]=await tx`select vault.create_secret(${apiKey}) as id`;
    const [row]=await tx`insert into private.connections(user_id,provider,status,vault_secret_id,expires_at) values(${session.user.id},'garmin','connected',${secret.id},${validated.expiresAt}) on conflict(user_id,provider) do update set status='connected',vault_secret_id=excluded.vault_secret_id,expires_at=excluded.expires_at,generation=private.connections.generation+1,error=null,updated_at=now() returning *`;
    await tx`update private.jobs set status='cancelled',payload='{}',updated_at=now() where user_id=${session.user.id} and provider='garmin' and status in ('queued','running')`;
    return connectionView(row);
  });
}
export async function disconnectGarmin(userId:string,deleteData:boolean){
  await getDb().begin(async tx=>{
    await tx`select user_id from public.profiles where user_id=${userId} for update`;
    const [old]=await tx`select * from private.connections where user_id=${userId} and provider='garmin' for update`;
    if(old?.vault_secret_id)await tx`delete from vault.secrets where id=${old.vault_secret_id}`;
    await tx`update private.connections set vault_secret_id=null,status='disconnected',generation=generation+1,expires_at=null,updated_at=now() where user_id=${userId} and provider='garmin'`;
    const jobs=await tx`update private.jobs set status='cancelled',payload='{}',updated_at=now() where user_id=${userId} and provider='garmin' and status in ('queued','running') returning message_id`;
    for(const job of jobs)if(job.message_id)await tx`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
    if(deleteData){
      await eraseGarminExecutionReferencesTx(tx,userId);
      await eraseGarminWorkoutReferencesTx(tx,userId);
      for(const table of ["daily_metrics","sleep_sessions","activities","raw_records","clinical_records","import_runs"])await tx`delete from ${tx("public."+table)} where user_id=${userId} and source_provider='garmin'`;
      await tx`delete from public.source_revisions where user_id=${userId} and (before_record->>'source_provider'='garmin' or after_record->>'source_provider'='garmin')`;
      // Derived snapshots can embed source values; removing them prevents a hidden copy after source erasure.
      await tx`delete from public.insight_snapshots where user_id=${userId}`;
    }
  });
}
export async function getConnectionSecret(userId:string,provider:string){const [row]=await getDb()`select s.decrypted_secret from private.connections c join vault.decrypted_secrets s on s.id=c.vault_secret_id where c.user_id=${userId} and c.provider=${provider} and c.status='connected'`;return row?.decrypted_secret as string|undefined;}
