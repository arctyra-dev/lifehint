import "server-only";
import type { JobView } from "@/contracts";
import { getDb, type Transaction } from "./db";
import { HttpError,uuid } from "./validation";

type Row = Record<string, unknown>;
export interface ClaimedJob { id: string; userId: string; kind: string; payload: Record<string, unknown>; accountGeneration: number; connectionGeneration: number | null; provider: string | null; leaseToken: string; messageId: number; attempts: number }
export function jobView(row: Row): JobView { return { id: String(row.id), kind: String(row.kind), status: row.status as JobView["status"], progress: Number(row.progress), message: row.message as string | null, createdAt: new Date(row.created_at as string).toISOString(), updatedAt: new Date(row.updated_at as string).toISOString() }; }
export async function enqueueJob(userId: string, kind: string, payload: Record<string, unknown>, requestId?: string, connectionProvider?: string): Promise<JobView> {
  return await getDb().begin(tx=>enqueueJobTx(tx,userId,kind,payload,requestId,connectionProvider)) as JobView;
}
export async function enqueueJobTx(tx:Transaction,userId:string,kind:string,payload:Record<string,unknown>,requestId?:string,connectionProvider?:string):Promise<JobView>{
    const [profile] = await tx`select * from public.profiles where user_id=${userId} for update`;
    if (!profile) throw new HttpError(404, "ACCOUNT_MISSING", "Kontoen finnes ikke.");
    if (requestId) { const [old] = await tx`select * from private.jobs where user_id=${userId} and request_id=${requestId}`; if (old) return jobView(old); }
    const [connection] = connectionProvider ? await tx`select * from private.connections where user_id=${userId} and provider=${connectionProvider} for update` : [];
    if (connectionProvider && connection?.status !== "connected") throw new HttpError(503, "PROVIDER_UNAVAILABLE", "Kilden er ikke tilkoblet.");
    const [job] = await tx`insert into private.jobs(user_id,kind,payload,request_id,account_generation,provider,connection_generation) values(${userId},${kind},${tx.json(payload as never)},${requestId ?? null},${profile.account_generation},${connectionProvider ?? null},${connection?.generation ?? null}) returning *`;
    const [message] = await tx`select pgmq.send('lifehint_jobs'::text, ${tx.json({ jobId: job.id })}::jsonb) as id`;
    await tx`update private.jobs set message_id=${message.id} where id=${job.id}`;
    return jobView(job);
}
export async function claimNextJob(leaseSeconds = 180): Promise<ClaimedJob | null> {
  // Commit PGMQ's message lock before taking application locks. Completion takes
  // profile -> connection -> job -> message, so retaining the read lock here
  // while waiting for the profile could otherwise deadlock with completion.
  const [message] = await getDb()`select * from pgmq.read('lifehint_jobs'::text,${leaseSeconds}::integer,1::integer)`;
  if (!message) return null;
  const queuedId=uuid.safeParse(message.message?.jobId);
  if(!queuedId.success){await getDb()`select pgmq.delete('lifehint_jobs'::text,${message.msg_id}::bigint)`;return null;}
  return await getDb().begin(async tx => {
    const [candidate]=await tx`select user_id,provider from private.jobs where id=${queuedId.data}`;
    if(!candidate){await tx`select pgmq.delete('lifehint_jobs'::text,${message.msg_id}::bigint)`;return null;}
    const [profile]=await tx`select account_generation from public.profiles where user_id=${candidate.user_id} for update`;
    const [connection]=candidate.provider?await tx`select status,generation from private.connections where user_id=${candidate.user_id} and provider=${candidate.provider} for update`:[];
    const [job]=await tx`select * from private.jobs where user_id=${candidate.user_id} and id=${queuedId.data} for update`;
    if(!profile||!job||!['queued','running'].includes(job.status)||job.account_generation!==profile.account_generation||job.provider!==candidate.provider||String(job.message_id)!==String(message.msg_id)||(job.provider&&(connection?.status!=='connected'||connection.generation!==job.connection_generation))){
      await tx`select pgmq.delete('lifehint_jobs'::text,${message.msg_id}::bigint)`;return null;
    }
    // A visibility race must not replace a still-valid worker's lease.
    if(job.status==='running'&&job.lease_until&&new Date(job.lease_until).getTime()>Date.now())return null;
    if(job.attempts>=5){
      await failOwnedCaptureTx(tx,job);
      await tx`update private.jobs set status='failed',message='Jobben ble avbrutt for mange ganger.',lease_token=null,lease_until=null,updated_at=now() where user_id=${job.user_id} and id=${job.id}`;
      await tx`select pgmq.delete('lifehint_jobs'::text,${message.msg_id}::bigint)`;return null;
    }
    const token = crypto.randomUUID();
    // Time spent waiting for the profile lock must not consume the new lease.
    await tx`select pgmq.set_vt('lifehint_jobs'::text,${message.msg_id}::bigint,${leaseSeconds}::integer)`;
    await tx`update private.jobs set status='running',attempts=attempts+1,lease_token=${token},lease_until=clock_timestamp()+${leaseSeconds}*interval '1 second',updated_at=now() where id=${job.id}`;
    return { id: job.id, userId: job.user_id, kind: job.kind, payload: job.payload, accountGeneration: job.account_generation, connectionGeneration: job.connection_generation, provider: job.provider, leaseToken: token, messageId: Number(message.msg_id), attempts: job.attempts + 1 };
  }) as ClaimedJob | null;
}
async function failOwnedCaptureTx(tx:Transaction,job:Row){
  if(job.kind!=='capture')return;
  const captureId=uuid.safeParse((job.payload as Record<string,unknown>|null)?.captureId);
  if(!captureId.success)return;
  const [capture]=await tx`update public.captures set status='failed',error='Opptaket kunne ikke behandles. Prøv igjen med et nytt opptak.',updated_at=now() where user_id=${String(job.user_id)} and id=${captureId.data} and status in ('queued','transcribing','extracting') returning id`;
  if(capture)await tx`delete from private.capture_audio where user_id=${String(job.user_id)} and capture_id=${capture.id}`;
}
export async function assertJobActive(job: ClaimedJob, tx: Transaction) {
  const [profile] = await tx`select * from public.profiles where user_id=${job.userId} for update`;
  if (!profile || profile.account_generation !== job.accountGeneration) throw new HttpError(409, "JOB_CANCELLED", "Jobben er avbrutt.");
  if (job.provider) { const [c] = await tx`select * from private.connections where user_id=${job.userId} and provider=${job.provider} for update`; if (!c || c.status !== "connected" || c.generation !== job.connectionGeneration) throw new HttpError(409, "JOB_CANCELLED", "Tilkoblingen er endret."); }
  const [active] = await tx`select id from private.jobs where user_id=${job.userId} and id=${job.id} and status='running' and lease_token=${job.leaseToken} and lease_until>now() for update`;
  if (!active) throw new HttpError(409, "JOB_CANCELLED", "Jobbleien har utløpt.");
}
export async function withActiveJob<T>(job: ClaimedJob, callback: (tx: Transaction) => Promise<T>): Promise<T> { return await getDb().begin(async tx => { await assertJobActive(job, tx); return callback(tx); }) as T; }
export async function completeJob(job: ClaimedJob) { await withActiveJob(job, async tx => { await tx`update private.jobs set status='succeeded',progress=100,payload='{}',lease_token=null,lease_until=null,updated_at=now() where id=${job.id}`; await tx`select pgmq.delete('lifehint_jobs'::text,${job.messageId}::bigint)`; }); }
export async function renewJob(job:ClaimedJob,leaseSeconds=180){if(!Number.isInteger(leaseSeconds)||leaseSeconds<10||leaseSeconds>600)throw new Error("INVALID_LEASE");await withActiveJob(job,async tx=>{await tx`select pgmq.set_vt('lifehint_jobs'::text,${job.messageId}::bigint,${leaseSeconds}::integer)`;await tx`update private.jobs set lease_until=now()+${leaseSeconds}*interval '1 second',updated_at=now() where id=${job.id}`;});}
export async function failJob(job: ClaimedJob, message: string, retryDelaySeconds?: number) {
  if(retryDelaySeconds!==undefined&&(!Number.isInteger(retryDelaySeconds)||retryDelaySeconds<0||retryDelaySeconds>86400))throw new Error("INVALID_RETRY_DELAY");
  await withActiveJob(job, async tx => {
    const retry = retryDelaySeconds !== undefined && job.attempts < 5;
    if(!retry){const [persisted]=await tx`select * from private.jobs where user_id=${job.userId} and id=${job.id} for update`;await failOwnedCaptureTx(tx,persisted);}
    await tx`update private.jobs set status=${retry ? "queued" : "failed"},message=${message.slice(0,300)},lease_token=null,lease_until=null,updated_at=now() where id=${job.id}`;
    if (retry) await tx`select pgmq.set_vt('lifehint_jobs'::text,${job.messageId}::bigint,${retryDelaySeconds!}::integer)`;
    else await tx`select pgmq.delete('lifehint_jobs'::text,${job.messageId}::bigint)`;
  });
}
export async function getJob(userId: string, id: string) { const [row] = await getDb()`select * from private.jobs where user_id=${userId} and id=${id}`; if (!row) throw new HttpError(404,"NOT_FOUND","Jobben finnes ikke."); return jobView(row); }
