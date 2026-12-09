import "server-only";
import { createExercise,getExercise,listExercises } from "./exercises";
import { exerciseCreateSchema } from "../domain/exercises";
import { listWorkoutTemplates,createWorkoutTemplate,getWorkoutTemplate,archiveWorkoutTemplate,setActivityWorkout,getActivityWorkout } from "./workouts";
import { workoutCreateSchema,workoutArchiveSchema,activityWorkoutInputSchema } from "../domain/workouts";
import { listWorkoutPrograms,createWorkoutProgram,updateWorkoutProgram,setWorkoutTemplateProgram } from "./workouts";
import { workoutProgramCreateSchema,workoutProgramUpdateSchema,workoutProgramMembershipSchema } from "../domain/workouts";
import { setWorkoutExerciseOrder } from "./workouts";
import { workoutExerciseOrderSchema } from "../domain/workouts";
import {setWorkoutProgramOrder} from "./workouts";
import {workoutProgramOrderSchema} from "../domain/workout-program-order";
import {listWorkoutVersions,createWorkoutVersion,listWorkoutProgramVersions} from './workout-versions';
import {workoutVersionCreateSchema} from '../domain/workout-versioning';
import {createWorkoutExecution,listWorkoutExecutions,getWorkoutExecution,updateWorkoutExecution,deleteWorkoutExecution} from './workout-executions';
import {workoutExecutionInputSchema,workoutExecutionUpdateSchema,workoutExecutionDeleteSchema} from '../domain/workout-executions';
import { getHealthRecord,saveHealthRecord,saveHealthPreferenceMetadata } from "./health-records";
import { healthRecordInputSchema,healthPreferenceMetadataPatchSchema } from "../domain/health-records";
import {listLabGroups,createLabGroup,renameLabGroup,setLabGroupOrder} from './lab-groups';
import {labGroupCreateSchema,labGroupRenameSchema,labGroupOrderSchema} from '../domain/lab-groups';
import { z,ZodError } from "zod";
import { entryInputSchema,placeInputSchema,localDateSchema } from "@/contracts";
import { healthEventInputSchema,healthEventPatchSchema } from "@/domain/health-events";
import { allowLocalOwnerBootstrap,createAuthClient,getAuthenticatedSession,requireRecentIdentity,requireSession,sessionView,profileView } from "./auth";
import { isLocalSupabase } from "@/lib/auth-environment";
import { getDb } from "./db";
import { assertLocalDate,assertSameOrigin,HttpError,uuid } from "./validation";
import { getDay,getHistory,getDayContext,getDashboard,getProfile,getConnections,getInsights,getInsight,getInsightVersions,saveEntry,undoEntry,placeView,eventView } from "./repository";
import { enqueueJob,getJob } from "./queue";
import { createCapture,getCapture,resolveCapture,undoCapture,deleteCapture,captureItemSchema } from "./captures";
import { connectGarmin,disconnectGarmin } from "./connections";
import { deleteAccount,exportAccount } from "./account";
import { ProviderError } from "@/integrations/types";
import { providerFailure } from "./provider-errors";
import { createStayWithWeatherJobs,enqueueWeatherSync } from "./weather-jobs";
import { createHealthEventWithInsights,updateHealthEventWithInsights } from "./event-jobs";
import { updateProfileWithInsights } from "./profile-jobs";
import { profilePatchSchema } from "../domain/profile-demographics";
import { savePlace } from "./places";
import { searchPlaces,placePreview } from "./place-search";
import { getEventMetrics } from "./event-metrics";
import { getEveningInsights } from "./evening-insights";
import { agentCallSchema } from "@/contracts/agent-tools";
import { agentActivity, browserAgentActor, connectAgent, runAgentTool } from "./agent-tools";
import { approveHealthProposal, listHealthProposals, rejectHealthProposal } from "./agent-health-review";

const headers={"Cache-Control":"private, no-store, max-age=0","Pragma":"no-cache","X-Content-Type-Options":"nosniff"};
const ok=(data:unknown,status=200)=>Response.json({data},{status,headers});
async function body(request:Request){try{return await request.json();}catch{throw new HttpError(400,"INVALID_JSON","Ugyldig forespørsel.");}}
const today=(timeZone:string)=>new Intl.DateTimeFormat("sv-SE",{timeZone}).format(new Date());
const dateParam=(value:string|null,fallback:string)=>localDateSchema.parse(value??fallback);
function insightPaging(url:URL){return {limit:url.searchParams.has("limit")?z.coerce.number().int().min(1).max(50).parse(url.searchParams.get("limit")):undefined,cursor:url.searchParams.get("cursor")??undefined};}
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
  if(route==="session"&&method==="GET")return ok(await sessionView(await getAuthenticatedSession({allowMfaPending:true}),url.hostname));
  if(route==="auth/code"&&method==="POST"){
    const {email}=z.object({email:z.string().email().max(254)}).strict().parse(await body(request));
    const normalized=email.toLowerCase();const canBootstrap=allowLocalOwnerBootstrap(normalized);
    const [existing]=await db`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id where lower(u.email)=${normalized}`;
    if(!canBootstrap&&!existing){
      if(!isLocalSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL))return ok({sent:true});
      throw new HttpError(403,"NOT_ALLOWED","Denne e-postadressen har ikke tilgang. Bruk adressen du ble invitert med.");
    }
    const client=await createAuthClient();const {error}=await client.auth.signInWithOtp({email:normalized,options:{shouldCreateUser:canBootstrap}});
    if(error)throw new HttpError(429,"OTP_UNAVAILABLE","Kunne ikke sende kode. Vent litt og prøv igjen.");
    return ok({sent:true});
  }
  if(route==="auth/verify"&&method==="POST"){
    const input=z.object({email:z.string().email(),token:z.string().regex(/^\d{6,10}$/)}).strict().parse(await body(request));const client=await createAuthClient();const {error}=await client.auth.verifyOtp({...input,type:"email"});if(error)throw new HttpError(400,"INVALID_CODE","Koden stemmer ikke eller har utløpt. Sjekk den nyeste e-posten, eller be om en ny kode.");return ok(await sessionView(await requireSession({allowMfaPending:true}),url.hostname));
  }
  if(route==="auth/logout"&&method==="POST"){const client=await createAuthClient();await client.auth.signOut();return ok({signedOut:true});}
  const session=await requireSession({allowMfaPending:route.startsWith("auth/mfa/")});const userId=session.user.id;const timeZone=session.profile.timeZone;
  if (path[0] === "agent-tools") {
    const actor = browserAgentActor(request, session);
    if (route === "agent-tools/connect" && method === "POST") return ok(await connectAgent(actor));
    if (route === "agent-tools/call" && method === "POST") {
      const call = agentCallSchema.parse(await body(request));
      return ok(await runAgentTool(actor, call, request.signal));
    }
    if (route === "agent-tools/activity" && method === "GET") return ok(await agentActivity(actor));
    if (route === "agent-tools/health-proposals" && method === "GET") return ok(await listHealthProposals(actor, session));
    if (path[1] === "health-proposals" && path.length === 4 && method === "POST") {
      if (path[3] === "approve") return ok(await approveHealthProposal(actor, session, uuid.parse(path[2])));
      if (path[3] === "reject") return ok(await rejectHealthProposal(actor, uuid.parse(path[2])));
    }
  }
  if(route==="exercises"&&method==="GET")return ok(await listExercises(userId,Object.fromEntries(url.searchParams)));
  if(route==="exercises"&&method==="POST")return ok(await createExercise(userId,exerciseCreateSchema.parse(await body(request))),201);
  if(path[0]==="exercises"&&path.length===2&&method==="GET")return ok(await getExercise(userId,uuid.parse(path[1])));
  if(route==="workout-templates"&&method==="GET")return ok({templates:await listWorkoutTemplates(userId)});
  if(route==="workout-programs"&&method==="GET")return ok({programs:await listWorkoutPrograms(userId)});
  if(route==="workout-programs"&&method==="POST")return ok(await createWorkoutProgram(userId,workoutProgramCreateSchema.parse(await body(request))),201);
  if(route==="workout-programs/order"&&method==="PATCH")return ok({programs:await setWorkoutProgramOrder(userId,workoutProgramOrderSchema.parse(await body(request)))});
  if(path[0]==="workout-programs"&&path.length===3&&path[2]==="versions"&&method==="GET")return ok(await listWorkoutProgramVersions(userId,uuid.parse(path[1]),insightPaging(url)));
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="versions"&&method==="GET")return ok(await listWorkoutVersions(userId,uuid.parse(path[1]),insightPaging(url)));
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="versions"&&method==="POST")return ok(await createWorkoutVersion(userId,uuid.parse(path[1]),workoutVersionCreateSchema.parse(await body(request))),201);
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="executions"&&method==="GET")return ok(await listWorkoutExecutions(userId,uuid.parse(path[1]),{...insightPaging(url),versionId:url.searchParams.has('version')?uuid.parse(url.searchParams.get('version')):undefined}));
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="executions"&&method==="POST")return ok(await createWorkoutExecution(userId,uuid.parse(path[1]),workoutExecutionInputSchema.parse(await body(request))),201);
  if(path[0]==="workout-executions"&&path.length===2&&method==="GET")return ok(await getWorkoutExecution(userId,uuid.parse(path[1])));
  if(path[0]==="workout-executions"&&path.length===2&&method==="PATCH")return ok(await updateWorkoutExecution(userId,uuid.parse(path[1]),workoutExecutionUpdateSchema.parse(await body(request))));
  if(path[0]==="workout-executions"&&path.length===2&&method==="DELETE")return ok(await deleteWorkoutExecution(userId,uuid.parse(path[1]),workoutExecutionDeleteSchema.parse(await body(request))));
  if(route==='workout-execution-activities'&&method==='GET'){
    const date=dateParam(url.searchParams.get('date'),today(timeZone));assertLocalDate(date,timeZone);
    const rows=await db`select id,name,start_at,duration_seconds,local_time_zone,(start_at at time zone local_time_zone)::date::text as local_date from public.activities where user_id=${userId} and source_provider='garmin' and (start_at at time zone local_time_zone)::date=${date} order by start_at desc,id desc limit 50`;
    return ok({activities:rows.map(row=>({id:row.id,name:row.name,startAt:new Date(row.start_at).toISOString(),durationSeconds:row.duration_seconds,localDate:row.local_date,timeZone:row.local_time_zone}))});
  }
  if(path[0]==="workout-programs"&&path.length===2&&method==="PATCH")return ok(await updateWorkoutProgram(userId,uuid.parse(path[1]),workoutProgramUpdateSchema.parse(await body(request))));
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="program"&&method==="PATCH")return ok(await setWorkoutTemplateProgram(userId,uuid.parse(path[1]),workoutProgramMembershipSchema.parse(await body(request))));
  if(path[0]==="workout-templates"&&path.length===3&&path[2]==="order"&&method==="PATCH")return ok(await setWorkoutExerciseOrder(userId,uuid.parse(path[1]),workoutExerciseOrderSchema.parse(await body(request))));
  if(route==="workout-templates"&&method==="POST")return ok(await createWorkoutTemplate(userId,workoutCreateSchema.parse(await body(request))),201);
  if(path[0]==="workout-templates"&&path.length===2&&method==="GET")return ok(await getWorkoutTemplate(userId,uuid.parse(path[1]),{cursor:url.searchParams.get("cursor")??undefined,version:url.searchParams.get('version')??undefined}));
  if(path[0]==="workout-templates"&&path.length===2&&method==="PATCH")return ok(await archiveWorkoutTemplate(userId,uuid.parse(path[1]),workoutArchiveSchema.parse(await body(request))));
  if(path[0]==="activities"&&path.length===3&&path[2]==="workout"&&method==="PUT")return ok(await setActivityWorkout(userId,uuid.parse(path[1]),activityWorkoutInputSchema.parse(await body(request))));
  if(path[0]==="activities"&&path.length===3&&path[2]==="workout"&&method==="GET")return ok(await getActivityWorkout(userId,uuid.parse(path[1])));
  if(route==="auth/mfa/enroll"&&method==="POST"){requireRecentIdentity(session);const {data,error}=await session.supabase.auth.mfa.enroll({factorType:"totp",friendlyName:"LifeHint"});if(error)throw new HttpError(400,"MFA_ENROLL_FAILED","Kunne ikke starte oppsettet av autentiseringsappen. Prøv igjen.");return ok({id:data.id,qrCode:data.totp.qr_code,secret:data.totp.secret});}
  if(route==="auth/mfa/verify"&&method==="POST"){const input=z.object({factorId:uuid,code:z.string().regex(/^\d{6}$/)}).strict().parse(await body(request));const {error}=await session.supabase.auth.mfa.challengeAndVerify(input);if(error)throw new HttpError(400,"MFA_INVALID_CODE","Koden stemmer ikke. Skriv inn en ny kode fra autentiseringsappen.");return ok({verified:true});}
  if(route==="dashboard"&&method==="GET"){const date=dateParam(url.searchParams.get("date"),today(timeZone));assertLocalDate(date,timeZone);return ok(await getDashboard(session.profile,date));}
  if(route==="day-context"&&method==="GET"){const date=dateParam(url.searchParams.get("date"),today(timeZone));assertLocalDate(date,timeZone);return ok(await getDayContext(userId,date));}
  if(route==="day"&&method==="GET"){const date=dateParam(url.searchParams.get("date"),today(timeZone));const kind=z.enum(["day","night"]).parse(url.searchParams.get("kind")??"day");const day=await getDay(userId,date,kind);assertLocalDate(date,day.registrationContext?.timeZone??timeZone);return ok(day);}
  if(route==="day"&&method==="PUT")return ok(await saveEntry(userId,entryInputSchema.strict().parse(await body(request)),timeZone));
  if(route==="day/undo"&&method==="POST"){const p=z.object({entryId:uuid,revision:z.number().int().positive(),requestId:uuid}).strict().parse(await body(request));await undoEntry(userId,p.entryId,p.revision,p.requestId);return ok({undone:true});}
  if(route==="history"&&method==="GET"){
    const from=dateParam(url.searchParams.get("from"),today(timeZone));
    const to=dateParam(url.searchParams.get("to"),today(timeZone));
    assertLocalDate(from,timeZone);
    assertLocalDate(to,timeZone);
    const trends = url.searchParams.get("view") === "trends"
      ? { source: z.enum(["garmin","manual","sheet","prototype","demo","met","frost"]).nullable().parse(url.searchParams.get("source")) }
      : undefined;
    return ok({days:await getHistory(userId,from,to,request.signal,trends)});
  }
  if(route==="events"&&method==="GET"){const rows=await db`select * from public.health_events where user_id=${userId} order by start_date desc`;const definitions=await db`select code,label from public.symptom_definitions where user_id=${userId} order by label`;return ok({events:rows.map(eventView),symptomDefinitions:definitions.map(row=>({code:String(row.code),label:String(row.label)}))});}
  if(path[0]==="events"&&path.length===3&&path[2]==="metrics"&&method==="GET")return ok(await getEventMetrics(userId,uuid.parse(path[1]),timeZone,{from:url.searchParams.get('from')??undefined,to:url.searchParams.get('to')??undefined}));
  if(route==="events"&&method==="POST")return ok(await createHealthEventWithInsights(userId,healthEventInputSchema.parse(await body(request))));
  if(path[0]==="events"&&path.length===2&&method==="PATCH")return ok(await updateHealthEventWithInsights(userId,uuid.parse(path[1]),healthEventPatchSchema.parse(await body(request))));
  if(route==="places/search"&&method==="POST"){
    if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Stedssøk er ikke tilgjengelig i demoen.");
    const p=z.object({query:z.string().min(3).max(250)}).strict().parse(await body(request));return ok({results:await searchPlaces(p.query)});
  }
  if(route==="places/preview"&&method==="POST"){
    if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Kart er ikke tilgjengelig i demoen.");
    const p=z.object({latitude:z.number().min(-90).max(90),longitude:z.number().min(-180).max(180)}).strict().parse(await body(request));return placePreview(p.latitude,p.longitude);
  }
  if(route==="places"&&method==="GET"){const places=await db`select * from public.places where user_id=${userId} order by favorite desc,name`;const stays=await db`select s.*,v.data->>'name' as name,v.data->>'timeZone' as time_zone from public.stays s join public.place_versions v on v.id=s.place_version_id and v.place_id=s.place_id and v.user_id=s.user_id where s.user_id=${userId} order by start_at desc`;return ok({places:places.map(row=>placeView(row,session.profile.defaultPlaceId)),stays:stays.map(r=>({id:r.id,placeId:r.place_id,placeVersionId:r.place_version_id,placeName:r.name,timeZone:r.time_zone,startAt:new Date(r.start_at).toISOString(),endAt:r.end_at?new Date(r.end_at).toISOString():null,kind:r.kind,confirmed:r.confirmed}))});}
  if((route==="places"&&method==="POST")||(path[0]==="places"&&path.length===2&&method==="PATCH")){
    const creating=method==="POST";const raw=await body(request);const p=(creating?placeInputSchema.strict():placeInputSchema.partial().extend({archived:z.boolean().optional()}).strict()).parse(raw);
    return ok(await savePlace(userId,p,creating?undefined:uuid.parse(path[1])));
  }
  if(route==="stays"&&method==="POST"){const p=z.object({placeId:uuid,startAt:z.string().datetime({offset:true}),endAt:z.string().datetime({offset:true}).nullable().optional(),kind:z.enum(["day","night","both"]),confirmed:z.boolean()}).strict().parse(await body(request));return ok(await createStayWithWeatherJobs(userId,p));}
  if(route==='lab-result-groups'&&method==='GET')return ok({groups:await listLabGroups(userId)});
  if(route==='lab-result-groups'&&method==='POST')return ok(await createLabGroup(userId,labGroupCreateSchema.parse(await body(request))),201);
  if(route==='lab-result-groups/order'&&method==='PATCH')return ok({groups:await setLabGroupOrder(userId,labGroupOrderSchema.parse(await body(request)))});
  if(path[0]==='lab-result-groups'&&path.length===2&&method==='PATCH')return ok(await renameLabGroup(userId,uuid.parse(path[1]),labGroupRenameSchema.parse(await body(request))));
  if(route==="health-records"&&method==="POST"){
    const raw=z.record(z.string(),z.unknown()).parse(await body(request)),fields={...raw};const requestId=z.string().uuid().optional().parse(raw.requestId);delete fields.requestId;
    return ok(await saveHealthRecord(userId,healthRecordInputSchema.parse(fields),undefined,undefined,requestId),201);
  }
  if(path[0]==="health-records"&&path.length===2&&method==="GET")return ok(await getHealthRecord(userId,uuid.parse(path[1])));
  if(path[0]==="health-records"&&path.length===2&&method==="PATCH"){
    const raw=z.record(z.string(),z.unknown()).parse(await body(request));
    if(raw.operation==="preference-metadata")return ok(await saveHealthPreferenceMetadata(userId,uuid.parse(path[1]),healthPreferenceMetadataPatchSchema.parse(raw)));
    const expectedRevision=z.number().int().positive().parse(raw.expectedRevision),requestId=z.string().uuid().optional().parse(raw.requestId);const fields={...raw};delete fields.expectedRevision;delete fields.requestId;
    return ok(await saveHealthRecord(userId,healthRecordInputSchema.parse(fields),uuid.parse(path[1]),expectedRevision,requestId));
  }
  if(route==="profile"&&method==="GET")return ok(await getProfile(session.profile));
  if(route==="profile"&&method==="PATCH"){const p=profilePatchSchema.parse(await body(request));const row=await updateProfileWithInsights(userId,p);return ok(profileView(row,session.profile.mfaEnabled));}
  if(route==="connections"&&method==="GET")return ok({connections:await getConnections(userId)});
  if(route==="connections/garmin"&&method==="PUT"){requireRecentIdentity(session);const p=z.object({apiKey:z.string().min(8).max(4096)}).strict().parse(await body(request));return ok(await connectGarmin(session,p.apiKey));}
  if(route==="connections/garmin"&&method==="DELETE"){requireRecentIdentity(session);const p=z.object({deleteData:z.boolean()}).strict().parse(await body(request));await disconnectGarmin(userId,p.deleteData);return ok({disconnected:true});}
  if(route==="sync"&&method==="POST"){const p=z.object({provider:z.enum(["garmin","weather"]).default("garmin")}).strict().parse(await body(request));if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Demodata synkroniseres ikke med eksterne tjenester.");if(p.provider==='weather')return ok(await enqueueWeatherSync(userId),202);return ok(await enqueueJob(userId,'sync_garmin',{timeZone},undefined,'garmin'),202);}
  if(path[0]==="jobs"&&path.length===2&&method==="GET")return ok(await getJob(userId,uuid.parse(path[1])));
  if(route==="captures"&&method==="POST"){
    if(!session.profile.aiConsent)throw new HttpError(403,"CONSENT_REQUIRED","Slå på KI-tolking under Meg før du sender tekst til OpenAI.");if(session.profile.isDemo)throw new HttpError(403,"DEMO_PROVIDER_BLOCKED","Teksttolking med OpenAI er ikke tilgjengelig i demoen.");if(!process.env.OPENAI_API_KEY)throw new HttpError(503,"OPENAI_UNAVAILABLE","OpenAI er ikke koblet til. Bruk skjemaet for å registrere opplysninger.");
    let raw:unknown;let audio: {bytes:Uint8Array;mimeType:string}|undefined;
    if(request.headers.get("content-type")?.includes("multipart/form-data")){const form=await request.formData();const file=form.get("file");if(!(file instanceof File)||file.size>12*1024*1024||file.size===0||!["audio/webm","audio/mp4","audio/mpeg","audio/wav","audio/ogg"].includes(file.type.split(";")[0]))throw new HttpError(400,"INVALID_AUDIO","Velg et lydopptak på opptil 90 sekunder.");audio={bytes:new Uint8Array(await file.arrayBuffer()),mimeType:file.type};raw={date:form.get("date"),kind:form.get("kind"),requestId:form.get("requestId")};}else raw=await body(request);
    const p=z.object({text:z.string().min(1).max(12000).optional(),date:localDateSchema,kind:z.enum(["day","night"]),placeId:uuid.nullable().optional(),placeVersionId:uuid.nullable().optional(),requestId:uuid,mode:z.enum(["draft","auto"]).optional(),expectedRevision:z.number().int().nonnegative().optional()}).strict().parse(raw);if(!p.text&&!audio)throw new HttpError(400,"EMPTY_CAPTURE","Skriv en tekst eller ta opp lyd.");return ok(await createCapture(userId,p,audio),202);
  }
  if(path[0]==="captures"&&path.length===2&&method==="GET")return ok(await getCapture(userId,uuid.parse(path[1])));
  if(path[0]==="captures"&&path.length===2&&method==="DELETE"){await deleteCapture(userId,uuid.parse(path[1]));return ok({deleted:true});}
  if(path[0]==="captures"&&path[2]==="resolve"&&path.length===3&&method==="POST"){const p=z.object({items:z.array(captureItemSchema).max(80),requestId:uuid}).strict().parse(await body(request));return ok(await resolveCapture(userId,uuid.parse(path[1]),p.items,p.requestId));}
  if(path[0]==="captures"&&path[2]==="undo"&&path.length===3&&method==="POST"){const p=z.object({requestId:uuid}).strict().parse(await body(request));return ok(await undoCapture(userId,uuid.parse(path[1]),p.requestId));}
  if(route==="insight-patterns"&&method==="GET")return ok(await getEveningInsights(userId,today(timeZone)));
  if(route==="insights"&&method==="GET"){const from=dateParam(url.searchParams.get("from"),"1900-01-01");const to=dateParam(url.searchParams.get("to"),today(timeZone));assertLocalDate(from,timeZone);assertLocalDate(to,timeZone);if(from>to)throw new HttpError(400,"INVALID_RANGE","Startdato må være før sluttdato.");return ok(await getInsights(userId,from,to,insightPaging(url)));}
  if(path[0]==="insights"&&path.length===2&&method==="GET")return ok(await getInsight(userId,uuid.parse(path[1])));
  if(path[0]==="insights"&&path.length===3&&path[2]==="versions"&&method==="GET")return ok(await getInsightVersions(userId,uuid.parse(path[1]),insightPaging(url)));
  if(route==="insights"&&method==="POST"){const p=z.object({date:localDateSchema}).strict().parse(await body(request));assertLocalDate(p.date,timeZone);return ok(await enqueueJob(userId,"insights",{date:p.date,timeZone}),202);}
  if(route==="export"&&method==="GET"){requireRecentIdentity(session);return new Response(JSON.stringify(await exportAccount(userId)),{headers:{...headers,"Content-Type":"application/json; charset=utf-8","Content-Disposition":"attachment; filename=lifehint-private-export.json"}});}
  if(route==="account"&&method==="DELETE"){requireRecentIdentity(session);z.object({confirmation:z.literal("DELETE")}).strict().parse(await body(request));await deleteAccount(userId);await session.supabase.auth.signOut();return ok({deleted:true});}
  throw new HttpError(404,"NOT_FOUND","Endepunktet finnes ikke.");
}
