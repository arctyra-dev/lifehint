import "server-only";
import { z,ZodError } from "zod";
import { entryInputSchema,placeInputSchema,localDateSchema,symptomSchema } from "@/contracts";
import { createAuthClient,getAuthenticatedSession,requireRecentIdentity,requireSession,sessionView,profileView } from "./auth";
import { getDb } from "./db";
import { assertLocalDate,assertSameOrigin,assertTimeZone,HttpError,uuid } from "./validation";
import { getDay,getDashboard,getProfile,getConnections,getInsights,saveEntry,undoEntry,placeView,eventView } from "./repository";
import { enqueueJob,getJob } from "./queue";
import { createCapture,getCapture,resolveCapture,undoCapture,deleteCapture,captureItemSchema } from "./captures";
import { connectGarmin,disconnectGarmin } from "./connections";
import { deleteAccount,exportAccount } from "./account";
import { ProviderError } from "@/integrations/types";
import { providerFailure } from "./provider-errors";
import { createStayWithWeatherJobs,enqueueWeatherSync } from "./weather-jobs";
import { createHealthEventWithInsights } from "./event-jobs";
import { updateProfileWithInsights } from "./profile-jobs";

const headers={"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff"};
const ok=(data:unknown,status=200)=>Response.json({data},{status,headers});
async function body(request:Request){try{return await request.json();}catch{throw new HttpError(400,"INVALID_JSON","Ugyldig forespørsel.");}}
const today=(timeZone:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone}).format(new Date());
const dateParam=(value:string|null,fallback:string)=>localDateSchema.parse(value??fallback);
export async function handleApi(request:Request,path:string[]) {
  try{return await dispatch(request,path);}catch(error){
    if(error instanceof ZodError)return Response.json({error:{code:"INVALID_INPUT",message:"Kontroller opplysningene du har fylt inn."}},{status:400,headers});
    if(error instanceof HttpError)return Response.json({error:{code:error.code,message:error.message}},{status:error.status,headers});
    if(error instanceof ProviderError){
      const failure=providerFailure(error);
      if(path.join('/')==='connections/garmin')console.warn('LifeHint Garmin connection failed',{upstreamStatus:error.status,category:failure.code});
      return Response.json({error:{code:failure.code,message:failure.message}},{status:failure.status,headers});
    }
    // No request bodies, SQL text, provider errors or health values are logged.
    return Response.json({error:{code:"SERVICE_UNAVAILABLE",message:"Tjenesten er ikke klar. Vent litt og prøv igjen."}},{status:503,headers});
  }
}
async function dispatch(request:Request,path:string[]):Promise<Response>{
  assertSameOrigin(request);
  const route=path.join("/");const method=request.method;const url=new URL(request.url);const db=getDb();
  if(route==="session"&&method==="GET")return ok(await sessionView(await getAuthenticatedSession({allowMfaPending:true})));
  if(route==="auth/code"&&method==="POST"){
    const {email}=z.object({email:z.string().email().max(254)}).strict().parse(await body(request));
    const normalized=email.toLowerCase();const owner=process.env.LIFEHINT_OWNER_EMAIL?.trim().toLowerCase();
    const [existing]=await db`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id where lower(u.email)=${normalized}`;
    if(normalized!==owner&&!existing)throw new HttpError(403,"NOT_ALLOWED","Denne e-postadressen har ikke tilgang. Bruk adressen du ble invitert med.");
    const client=await createAuthClient();const {error}=await client.auth.signInWithOtp({email:normalized,options:{shouldCreateUser:normalized===owner}});
    if(error)throw new HttpError(429,"OTP_UNAVAILABLE","Kunne ikke sende kode. Vent litt og prøv igjen.");
    return ok({sent:true});
  }
  if(route==="auth/verify"&&method==="POST"){
    const input=z.object({email:z.string().email(),token:z.string().regex(/^\d{6,10}$/)}).strict().parse(await body(request));const client=await createAuthClient();const {error}=await client.auth.verifyOtp({...input,type:"email"});if(error)throw new HttpError(400,"INVALID_CODE","Koden stemmer ikke eller har utløpt. Sjekk den nyeste e-posten, eller be om en ny kode.");return ok(await sessionView(await requireSession({allowMfaPending:true})));
  }
  if(route==="auth/logout"&&method==="POST"){const client=await createAuthClient();await client.auth.signOut();return ok({signedOut:true});}
  const session=await requireSession({allowMfaPending:route.startsWith("auth/mfa/")});const userId=session.user.id;const timeZone=session.profile.timeZone;
  if(route==="auth/mfa/enroll"&&method==="POST"){requireRecentIdentity(session);const {data,error}=await session.supabase.auth.mfa.enroll({factorType:"totp",friendlyName:"LifeHint"});if(error)throw new HttpError(400,"MFA_ENROLL_FAILED","Kunne ikke starte oppsettet av autentiseringsappen. Prøv igjen.");return ok({id:data.id,qrCode:data.totp.qr_code,secret:data.totp.secret});}
  if(route==="auth/mfa/verify"&&method==="POST"){const input=z.object({factorId:uuid,code:z.string().regex(/^\d{6}$/)}).strict().parse(await body(request));const {error}=await session.supabase.auth.mfa.challengeAndVerify(input);if(error)throw new HttpError(400,"MFA_INVALID_CODE","Koden stemmer ikke. Skriv inn en ny kode fra autentiseringsappen.");return ok({verified:true});}
  if(route==="dashboard"&&method==="GET"){const date=dateParam(url.searchParams.get("date"),today(timeZone));assertLocalDate(date,timeZone);return ok(await getDashboard(session.profile,date));}
  if(route==="day"&&method==="GET"){const date=dateParam(url.searchParams.get("date"),today(timeZone));assertLocalDate(date,timeZone);const kind=z.enum(["day","night"]).parse(url.searchParams.get("kind")??"day");return ok(await getDay(userId,date,kind));}
  if(route==="day"&&method==="PUT")return ok(await saveEntry(userId,entryInputSchema.strict().parse(await body(request)),timeZone));
  if(route==="day/undo"&&method==="POST"){const p=z.object({entryId:uuid,revision:z.number().int().positive(),requestId:uuid}).strict().parse(await body(request));await undoEntry(userId,p.entryId,p.revision,p.requestId);return ok({undone:true});}
  if(route==="history"&&method==="GET"){const from=dateParam(url.searchParams.get("from"),today(timeZone));const to=dateParam(url.searchParams.get("to"),today(timeZone));assertLocalDate(from,timeZone);assertLocalDate(to,timeZone);const span=(Date.parse(to)-Date.parse(from))/86400000;if(span<0||span>366)throw new HttpError(400,"INVALID_RANGE","Velg opptil ett år av gangen.");const days=[];for(let i=0;i<=span;i++){const date=new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10);days.push(await getDay(userId,date,"day"),await getDay(userId,date,"night"));}return ok({days});}
  if(route==="events"&&method==="GET"){const rows=await db`select * from public.health_events where user_id=${userId} order by start_date desc`;return ok({events:rows.map(eventView)});}
  if(route==="events"&&method==="POST"){const p=z.object({type:z.enum(["illness","injury","other"]),title:z.string().min(1).max(200),startDate:localDateSchema,endDate:localDateSchema.nullable().optional(),notes:z.string().max(8000).default(""),symptoms:z.array(symptomSchema).max(40).default([])}).strict().parse(await body(request));return ok(await createHealthEventWithInsights(userId,p));}
  if(route==="places"&&method==="GET"){const places=await db`select * from public.places where user_id=${userId} order by favorite desc,name`;const stays=await db`select s.*,p.name from public.stays s join public.places p on p.id=s.place_id and p.user_id=s.user_id where s.user_id=${userId} order by start_at desc`;return ok({places:places.map(placeView),stays:stays.map(r=>({id:r.id,placeId:r.place_id,placeName:r.name,startAt:new Date(r.start_at).toISOString(),endAt:r.end_at?new Date(r.end_at).toISOString():null,kind:r.kind,confirmed:r.confirmed}))});}
  if((route==="places"&&method==="POST")||(path[0]==="places"&&path.length===2&&method==="PATCH")){
    const creating=method==="POST";const raw=await body(request);const p=(creating?placeInputSchema.strict():placeInputSchema.partial().extend({archived:z.boolean().optional()}).strict()).parse(raw);if(p.timeZone)assertTimeZone(p.timeZone);
    const place=await db.begin(async tx=>{await tx`select user_id from public.profiles where user_id=${userId} for update`;let row;if(creating){[row]=await tx`insert into public.places(user_id,name,latitude,longitude,time_zone,favorite) values(${userId},${p.name!},${p.latitude??null},${p.longitude??null},${p.timeZone!},${p.favorite??true}) returning *`;}else{const id=uuid.parse(path[1]);const [old]=await tx`select * from public.places where user_id=${userId} and id=${id} for update`;if(!old)throw new HttpError(404,"NOT_FOUND","Stedet finnes ikke.");[row]=await tx`update public.places set name=${p.name??old.name},latitude=${p.latitude===undefined?old.latitude:p.latitude},longitude=${p.longitude===undefined?old.longitude:p.longitude},time_zone=${p.timeZone??old.time_zone},favorite=${p.favorite??old.favorite},archived=${"archived" in p?p.archived??old.archived:old.archived},version=version+1,updated_at=now() where user_id=${userId} and id=${id} returning *`;}
      const view=placeView(row);await tx`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${row.id},${row.version},${tx.json(view as never)})`;return view;});return ok(place);
  }
  if(route==="stays"&&method==="POST"){const p=z.object({placeId:uuid,startAt:z.string().datetime({offset:true}),endAt:z.string().datetime({offset:true}).nullable().optional(),kind:z.enum(["day","night","both"]),confirmed:z.boolean()}).strict().parse(await body(request));return ok(await createStayWithWeatherJobs(userId,p));}
  if(route==="profile"&&method==="GET")return ok(await getProfile(session.profile));
  if(route==="profile"&&method==="PATCH"){const p=z.object({displayName:z.string().max(120).optional(),timeZone:z.string().optional(),aiConsent:z.boolean().optional(),autoLog:z.boolean().optional()}).strict().parse(await body(request));const row=await updateProfileWithInsights(userId,p);return ok(profileView(row,session.profile.mfaEnabled));}
  if(route==="connections"&&method==="GET")return ok({connections:await getConnections(userId)});
  if(route==="connections/garmin"&&method==="PUT"){requireRecentIdentity(session);const p=z.object({apiKey:z.string().min(8).max(4096)}).strict().parse(await body(request));return ok(await connectGarmin(session,p.apiKey));}
  if(route==="connections/garmin"&&method==="DELETE"){requireRecentIdentity(session);const p=z.object({deleteData:z.boolean()}).strict().parse(await body(request));await disconnectGarmin(userId,p.deleteData);return ok({disconnected:true});}
  if(route==="sync"&&method==="POST"){const p=z.object({provider:z.enum(["garmin","weather"]).default("garmin")}).strict().parse(await body(request));if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Demodata synkroniseres ikke med eksterne tjenester.");if(p.provider==='weather')return ok(await enqueueWeatherSync(userId),202);return ok(await enqueueJob(userId,'sync_garmin',{timeZone},undefined,'garmin'),202);}
  if(path[0]==="jobs"&&path.length===2&&method==="GET")return ok(await getJob(userId,uuid.parse(path[1])));
  if(route==="captures"&&method==="POST"){
    if(!session.profile.aiConsent)throw new HttpError(403,"CONSENT_REQUIRED","Slå på KI-tolking under Meg før du sender tekst til OpenAI.");if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Teksttolking med OpenAI er ikke tilgjengelig i demoen.");if(!process.env.OPENAI_API_KEY)throw new HttpError(503,"OPENAI_UNAVAILABLE","OpenAI er ikke koblet til. Bruk skjemaet for å registrere opplysninger.");
    let raw:unknown;let audio: {bytes:Uint8Array;mimeType:string}|undefined;
    if(request.headers.get("content-type")?.includes("multipart/form-data")){const form=await request.formData();const file=form.get("file");if(!(file instanceof File)||file.size>12*1024*1024||file.size===0||!["audio/webm","audio/mp4","audio/mpeg","audio/wav","audio/ogg"].includes(file.type.split(";")[0]))throw new HttpError(400,"INVALID_AUDIO","Velg et lydopptak på opptil 90 sekunder.");audio={bytes:new Uint8Array(await file.arrayBuffer()),mimeType:file.type};raw={date:form.get("date"),kind:form.get("kind"),requestId:form.get("requestId")};}else raw=await body(request);
    const p=z.object({text:z.string().min(1).max(12000).optional(),date:localDateSchema,kind:z.enum(["day","night"]),requestId:uuid}).strict().parse(raw);if(!p.text&&!audio)throw new HttpError(400,"EMPTY_CAPTURE","Skriv en tekst eller ta opp lyd.");assertLocalDate(p.date,timeZone);return ok(await createCapture(userId,p,audio),202);
  }
  if(path[0]==="captures"&&path.length===2&&method==="GET")return ok(await getCapture(userId,uuid.parse(path[1])));
  if(path[0]==="captures"&&path.length===2&&method==="DELETE"){await deleteCapture(userId,uuid.parse(path[1]));return ok({deleted:true});}
  if(path[0]==="captures"&&path[2]==="resolve"&&path.length===3&&method==="POST"){const p=z.object({items:z.array(captureItemSchema).max(80),requestId:uuid}).strict().parse(await body(request));return ok(await resolveCapture(userId,uuid.parse(path[1]),p.items,p.requestId));}
  if(path[0]==="captures"&&path[2]==="undo"&&path.length===3&&method==="POST"){const p=z.object({requestId:uuid}).strict().parse(await body(request));return ok(await undoCapture(userId,uuid.parse(path[1]),p.requestId));}
  if(route==="insights"&&method==="GET"){const from=dateParam(url.searchParams.get("from"),"1900-01-01");const to=dateParam(url.searchParams.get("to"),today(timeZone));assertLocalDate(from,timeZone);assertLocalDate(to,timeZone);if(from>to)throw new HttpError(400,"INVALID_RANGE","Startdato må være før sluttdato.");return ok({insights:await getInsights(userId,from,to)});}
  if(route==="insights"&&method==="POST"){const p=z.object({date:localDateSchema}).strict().parse(await body(request));assertLocalDate(p.date,timeZone);return ok(await enqueueJob(userId,"insights",{date:p.date,timeZone}),202);}
  if(route==="export"&&method==="GET"){requireRecentIdentity(session);return new Response(JSON.stringify(await exportAccount(userId)),{headers:{...headers,"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=lifehint-private-export.json"}});}
  if(route==="account"&&method==="DELETE"){requireRecentIdentity(session);z.object({confirmation:z.literal("DELETE")}).strict().parse(await body(request));await deleteAccount(userId);await session.supabase.auth.signOut();return ok({deleted:true});}
  throw new HttpError(404,"NOT_FOUND","Endepunktet finnes ikke.");
}
