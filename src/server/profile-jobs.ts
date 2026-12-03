import "server-only";
import { getDb } from "./db";
import { enqueueJobTx } from "./queue";
import { assertTimeZone,HttpError } from "./validation";
import { profileLocalDate,profilePatchSchema,type ProfilePatch } from "../domain/profile-demographics";

export type { ProfilePatch } from "../domain/profile-demographics";
/** A display timezone change schedules its current date, preserving all dated source evidence. */
export async function updateProfileWithInsights(userId:string,input:ProfilePatch,now=new Date()):Promise<Record<string,unknown>> {
  input=profilePatchSchema.parse(input);
  if(input.timeZone!==undefined)assertTimeZone(input.timeZone);
  return await getDb().begin(async tx=>{
    const [old]=await tx`select * from public.profiles where user_id=${userId} for update`;
    if(!old)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
    // Legacy API callers may set a fallback only while no default place exists.
    const timeZone=old.default_place_id?old.time_zone:input.timeZone??old.time_zone;
    const birthDate=input.birthDate===undefined?old.birth_date:input.birthDate;
    const birthDateText=birthDate instanceof Date?birthDate.toISOString().slice(0,10):birthDate;
    if(birthDateText && birthDateText>profileLocalDate(timeZone,now))throw new HttpError(400,"FUTURE_BIRTH_DATE","Fødselsdatoen kan ikke ligge frem i tid.");
    const [row]=await tx`update public.profiles set display_name=${input.displayName??old.display_name},time_zone=${timeZone},ai_consent=${input.aiConsent??old.ai_consent},auto_log=${input.autoLog??old.auto_log},birth_date=${birthDate},biological_sex=${input.biologicalSex===undefined?old.biological_sex:input.biologicalSex},default_sleeping_arrangement=${input.defaultSleepingArrangement===undefined?old.default_sleeping_arrangement:input.defaultSleepingArrangement},updated_at=now() where user_id=${userId} returning *`;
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
