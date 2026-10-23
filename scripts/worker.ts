import { setTimeout as delay } from "node:timers/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadLocalEnv } from "./env";

loadLocalEnv(resolve(fileURLToPath(new URL("..",import.meta.url))));
// Environment is loaded before importing server modules; no secrets or health records are logged.
const { getDb }=await import("../src/server/db");
const { handleJob }=await import("../src/worker/handlers");
const { queueDependencies,runNextJob }=await import("../src/worker/runtime");
const { scheduleDueJobs }=await import("../src/worker/scheduler");

const stopping=new AbortController();
process.once("SIGINT",()=>stopping.abort());process.once("SIGTERM",()=>stopping.abort());
const databaseUrl=process.env.DATABASE_URL?new URL(process.env.DATABASE_URL):null;
if(!databaseUrl||!["localhost","127.0.0.1","[::1]"].includes(databaseUrl.hostname)||!["55322","55332"].includes(databaseUrl.port)||databaseUrl.pathname!=="/postgres")throw new Error("LIFEHINT_LOCAL_DATABASE_REQUIRED");
console.info("LifeHint worker started.");
let nextSchedule=0;
try {
  while(!stopping.signal.aborted){
    try {
      if(Date.now()>=nextSchedule){await scheduleDueJobs();nextSchedule=Date.now()+60_000;}
      const found=await runNextJob({...queueDependencies,handle:handleJob},stopping.signal);
      if(!found)await delay(1000,undefined,{signal:stopping.signal});
    } catch {
      if(stopping.signal.aborted)break;
      console.error("LifeHint worker could not process work. Retrying shortly.");
      await delay(5000,undefined,{signal:stopping.signal}).catch(()=>{});
    }
  }
} finally {await getDb().end({timeout:5});console.info("LifeHint worker stopped.");}
