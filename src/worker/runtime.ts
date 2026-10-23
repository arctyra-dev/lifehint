import { claimNextJob, completeJob, failJob, renewJob, type ClaimedJob } from "../server/queue";
import { isCancelled, retryDelay } from "./policy";

export interface WorkerDependencies {
  claim:()=>Promise<ClaimedJob|null>;
  renew:(job:ClaimedJob)=>Promise<void>;
  complete:(job:ClaimedJob)=>Promise<void>;
  fail:(job:ClaimedJob,message:string,delay?:number)=>Promise<void>;
  handle:(job:ClaimedJob,signal:AbortSignal)=>Promise<void>;
}
export const queueDependencies={claim:claimNextJob,renew:renewJob,complete:completeJob,fail:failJob};
export async function runNextJob(dependencies: WorkerDependencies, stopping?: AbortSignal): Promise<boolean> {
  if(stopping?.aborted)return false;
  const job=await dependencies.claim(); if(!job)return false;
  const controller=new AbortController(); let leaseError:unknown; let renewing=false; let renewal:Promise<void>|undefined;
  const stop=()=>controller.abort(); stopping?.addEventListener("abort",stop,{once:true});
  const timer=setInterval(()=>{
    if(renewing || controller.signal.aborted)return;
    renewing=true;
    renewal=dependencies.renew(job).catch(error=>{leaseError=error;controller.abort();}).finally(()=>{renewing=false;});
  },45_000); timer.unref();
  try {
    await dependencies.handle(job,controller.signal);
    clearInterval(timer); await renewal;
    if(leaseError)throw leaseError;
    if(controller.signal.aborted)throw Object.assign(new Error("Worker stopping"),{code:"WORKER_STOPPING"});
    await dependencies.complete(job);
  } catch(error) {
    if(!isCancelled(error)) {
      const delay=stopping?.aborted?0:retryDelay(error,job.attempts);
      try { await dependencies.fail(job,delay===undefined?"Jobben kunne ikke fullføres. Kontroller innstillinger og prøv igjen.":"Tjenesten er midlertidig utilgjengelig. Prøver igjen.",delay); }
      catch(failure){if(!isCancelled(failure))throw failure;}
    }
  } finally { clearInterval(timer); stopping?.removeEventListener("abort",stop); }
  return true;
}
