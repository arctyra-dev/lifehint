import { createHash } from "node:crypto";
import { getDb } from "../server/db";
import { enqueueJobTx } from "../server/queue";
import { garminScheduleSlot, localDate } from "./policy";

/** Stable request identity across worker restarts and concurrent scheduler processes. */
export function scheduledRequestId(userId:string,kind:string,slot:string):string {
  const hex=createHash("sha256").update(JSON.stringify(["lifehint-scheduler-v1",userId,kind,slot])).digest("hex");
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-8${hex.slice(17,20)}-${hex.slice(20,32)}`;
}
export async function scheduleDueJobs(now=new Date()):Promise<void>{
  const db=getDb();const users=await db`select user_id from public.profiles order by user_id limit 100`;
  for(const user of users)await db.begin(async tx=>{
    const [profile]=await tx`select * from public.profiles where user_id=${user.user_id} for update`;if(!profile)return;
    const hour=now.toISOString().slice(0,13),halfDay=`${now.toISOString().slice(0,10)}:${now.getUTCHours()<12?"00":"12"}`;
    await enqueueJobTx(tx,profile.user_id,"cleanup",{},scheduledRequestId(profile.user_id,"cleanup",hour));
    const date=localDate(now,profile.time_zone);
    const [insightPending]=await tx`select id from private.jobs where user_id=${profile.user_id} and kind='insights' and status in ('queued','running') and payload->>'date'=${date} limit 1`;
    if(!insightPending)await enqueueJobTx(tx,profile.user_id,"insights",{date},scheduledRequestId(profile.user_id,"insights",halfDay));
    if(profile.is_demo)return;
    const [weatherPending]=await tx`select id from private.jobs where user_id=${profile.user_id} and kind='sync_weather' and status in ('queued','running') and account_generation=${profile.account_generation} and payload->>'date'=${date} and payload->>'kind' is null limit 1`;
    if(!weatherPending){
      // Advance at local midnight even when the UTC half-day has not changed.
      const localHour=Number(new Intl.DateTimeFormat("en-GB",{timeZone:profile.time_zone,hour:"2-digit",hourCycle:"h23"}).format(now));
      const weatherSlot=`local:${date}:${localHour<12?"00":"12"}`;
      await enqueueJobTx(tx,profile.user_id,"sync_weather",{date},scheduledRequestId(profile.user_id,"sync_weather",weatherSlot));
    }
    const [connection]=await tx`select * from private.connections where user_id=${profile.user_id} and provider='garmin' and status='connected' for update`;
    if(!connection)return;
    const [pending]=await tx`select id from private.jobs where user_id=${profile.user_id} and provider='garmin' and kind='sync_garmin' and status in ('queued','running') limit 1`;
    // The device must have uploaded to Garmin; this queues a bounded refresh,
    // not a guarantee that complete activity data is available at each slot.
    if(!pending)await enqueueJobTx(tx,profile.user_id,"sync_garmin",{},scheduledRequestId(profile.user_id,`sync_garmin:${connection.generation}`,garminScheduleSlot(now)),"garmin");
  });
}
