import "server-only";
import { placeInputSchema, type Place } from "@/contracts";
import { z } from "zod";
import { getDb } from "./db";
import { coordinateTimeZone } from "./place-search";
import { HttpError } from "./validation";
import { enqueueJobTx } from "./queue";
import { localDate } from "../worker/policy";

const patchSchema=placeInputSchema.partial().extend({archived:z.boolean().optional()}).strict();
export type PlacePatch=z.infer<typeof patchSchema>;
export function placeView(row:Record<string,unknown>,defaultPlaceId?:unknown):Place {
  return {id:String(row.id),name:String(row.name),latitude:row.latitude as number|null,longitude:row.longitude as number|null,timeZone:String(row.time_zone),favorite:Boolean(row.favorite),archived:Boolean(row.archived),version:Number(row.version),isDefault:row.id===defaultPlaceId,geocoding:row.geocoding as Place["geocoding"]??null};
}
export async function savePlace(userId:string,raw:PlacePatch,id?:string):Promise<Place> {
  const input=(id?patchSchema:placeInputSchema.strict()).parse(raw);
  return await getDb().begin(async tx=>{
    const [profile]=await tx`select * from public.profiles where user_id=${userId} for update`;
    if(!profile)throw new HttpError(404,"ACCOUNT_MISSING","Kontoen finnes ikke.");
    const [old]=id?await tx`select * from public.places where user_id=${userId} and id=${id} for update`:[];
    if(id&&!old)throw new HttpError(404,"NOT_FOUND","Stedet finnes ikke.");
    const latitude=input.latitude===undefined?old?.latitude??null:input.latitude;
    const longitude=input.longitude===undefined?old?.longitude??null:input.longitude;
    if((latitude===null)!==(longitude===null))throw new HttpError(400,"INVALID_COORDINATES","Velg et sted med både breddegrad og lengdegrad.");
    const archived="archived" in input?input.archived??old?.archived??false:old?.archived??false;
    const becomingDefault=input.isDefault===true;
    if(becomingDefault&&(latitude===null||longitude===null||archived))throw new HttpError(400,"DEFAULT_PLACE_UNAVAILABLE","Velg stedet i søket før du bruker det som standardsted.");
    const locationChanged=input.latitude!==undefined||input.longitude!==undefined;
    const timeZone=(locationChanged||becomingDefault||!old)&&latitude!==null&&longitude!==null
      ?coordinateTimeZone(latitude,longitude):old?.time_zone??profile.time_zone;
    const coordinatesChanged=old&&(old.latitude!==latitude||old.longitude!==longitude);
    const geocoding=input.geocoding!==undefined?input.geocoding:coordinatesChanged?null:old?.geocoding??null;
    const values={name:input.name??old?.name,latitude,longitude,time_zone:timeZone,favorite:input.favorite??old?.favorite??true,archived,geocoding:geocoding?tx.json(geocoding):null,updated_at:new Date()};
    // Preference-only toggles do not manufacture new geographic versions.
    const changed=!old||values.name!==old.name||latitude!==old.latitude||longitude!==old.longitude||timeZone!==old.time_zone||JSON.stringify(geocoding)!==JSON.stringify(old.geocoding??null);
    const [row]=old?await tx`update public.places set ${tx({...values,version:old.version+(changed?1:0)})} where user_id=${userId} and id=${id!} returning *`
      :await tx`insert into public.places ${tx({...values,user_id:userId})} returning *`;
    if(changed)await tx`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${row.id},${row.version},${tx.json(placeView(row) as never)})`;
    let defaultPlaceId=profile.default_place_id;
    if(becomingDefault)defaultPlaceId=row.id;
    if(defaultPlaceId===row.id&&(archived||input.isDefault===false))defaultPlaceId=null;
    const defaultZone=defaultPlaceId===row.id?timeZone:profile.time_zone;
    await tx`update public.profiles set default_place_id=${defaultPlaceId},time_zone=${defaultZone},updated_at=now() where user_id=${userId}`;
    const date=localDate(new Date(),defaultZone);
    if(!profile.is_demo&&defaultPlaceId===row.id&&(changed||profile.default_place_id!==row.id)){
      // A queued job resolves the latest preference. A running one may already have read the old version.
      const [queued]=await tx`select id from private.jobs where user_id=${userId} and kind='sync_weather' and status='queued' and account_generation=${profile.account_generation} and payload->>'date'=${date} and payload->>'kind' is null limit 1`;
      if(!queued)await enqueueJobTx(tx,userId,"sync_weather",{date,timeZone:defaultZone});
    }
    if(defaultZone!==profile.time_zone){
      await enqueueJobTx(tx,userId,"insights",{date,timeZone:defaultZone});
    }
    return placeView(row,defaultPlaceId);
  }) as Place;
}
