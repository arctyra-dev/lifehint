import "server-only";
import { getDb } from "./db";
import { enqueueJobTx } from "./queue";
import { assertTimeZone,HttpError } from "./validation";

export interface ProfilePatch { displayName?:string;timeZone?:string;aiConsent?:boolean;autoLog?:boolean }
/** A display timezone change schedules its current date, preserving all dated source evidence. */
export async function updateProfileWithInsights(userId:string,input:ProfilePatch,now=new Date()):Promise<Record<string,unknown>> {
  if(input.timeZone!==undefined)assertTimeZone(input.timeZone);
  return await getDb().begin(async tx=>{
    const [old]=await tx`select * from public.profiles where user_id=${userId} for update`;
    if(!old)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
    const timeZone=input.timeZone??old.time_zone;
    const [row]=await tx`update public.profiles set display_name=${input.displayName??old.display_name},time_zone=${timeZone},ai_consent=${input.aiConsent??old.ai_consent},auto_log=${input.autoLog??old.auto_log},updated_at=now() where user_id=${userId} returning *`;
    if(input.aiConsent!==undefined)await tx`insert into public.consent_events(user_id,feature,granted) values(${userId},'openai',${input.aiConsent})`;
    if(timeZone!==old.time_zone){
      const date=new Intl.DateTimeFormat("sv-SE",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).format(now);
      const [pending]=await tx`select id from private.jobs where user_id=${userId} and account_generation=${old.account_generation} and kind='insights' and payload->>'date'=${date} and (status='queued' or (status='running' and payload->>'insightChecked' is distinct from 'true')) limit 1`;
      // A checked-but-still-running job needs a successor; permanent scheduler IDs are intentionally absent.
      if(!pending)await enqueueJobTx(tx,userId,"insights",{date,timeZone});
    }
    return row;
  }) as Record<string,unknown>;
}
