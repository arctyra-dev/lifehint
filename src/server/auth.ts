import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { UserProfile, SessionView } from "@/contracts";
import { isLocalSupabase, isLoopbackHostname } from "@/lib/auth-environment";
import { getDb } from "./db";
import { HttpError } from "./validation";

export function allowLocalOwnerBootstrap(email: string | undefined) {
  const owner = process.env.LIFEHINT_OWNER_EMAIL?.trim().toLowerCase();
  return Boolean(owner && email?.toLowerCase() === owner && isLocalSupabase(process.env.NEXT_PUBLIC_SUPABASE_URL));
}

export async function createAuthClient({ readOnly = false } = {}) {
  const jar = await cookies();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new HttpError(503,"AUTH_UNAVAILABLE","Innlogging er ikke tilgjengelig akkurat nå.");
  return createServerClient(url,key,{cookies:{getAll:()=>jar.getAll(),setAll:values=>{ if (readOnly) return; for(const {name,value,options} of values) jar.set(name,value,{...options,httpOnly:true,sameSite:"lax",secure:true}); }}});
}
export function profileView(row: Record<string, unknown>, mfaEnabled = false): UserProfile { return {userId:String(row.user_id),displayName:String(row.display_name),timeZone:String(row.time_zone),isDemo:Boolean(row.is_demo),mfaEnabled,aiConsent:Boolean(row.ai_consent),autoLog:Boolean(row.auto_log),defaultPlaceId:row.default_place_id as string|null,defaultSleepingArrangement:(row.default_sleeping_arrangement??null) as UserProfile["defaultSleepingArrangement"],birthDate:row.birth_date instanceof Date?row.birth_date.toISOString().slice(0,10):typeof row.birth_date==="string"?row.birth_date.slice(0,10):null,biologicalSex:(row.biological_sex??null) as UserProfile["biologicalSex"]}; }
export async function getUserProfile(userId:string):Promise<UserProfile|null> { const [row]=await getDb()`select * from public.profiles where user_id=${userId}`; return row?profileView(row):null; }
export async function getAuthenticatedSession(options: {allowMfaPending?:boolean;readOnly?:boolean}={}) {
  const supabase=await createAuthClient(options);
  const {data:{user},error}=await supabase.auth.getUser();
  if(error || !user) return null;
  const {data: verified,error:claimError}=await supabase.auth.getClaims();
  if(claimError || !verified?.claims) return null;
  const claims=verified.claims;
  const [live]=await getDb()`select id from auth.sessions where user_id=${user.id} and id::text=${String(claims.session_id ?? "")}`;
  if(!live) return null;
  let [row]=await getDb()`select * from public.profiles where user_id=${user.id}`;
  if(!row) {
    if(!allowLocalOwnerBootstrap(user.email)) throw new HttpError(403,"NOT_ALLOWED","Denne kontoen har ikke tilgang.");
    [row]=await getDb()`insert into public.profiles(user_id) values(${user.id}) on conflict(user_id) do update set user_id=excluded.user_id returning *`;
  }
  const [factor]=await getDb()`select id from auth.mfa_factors where user_id=${user.id} and status='verified' limit 1`;
  if(factor && claims.aal!=="aal2" && !options.allowMfaPending) throw new HttpError(403,"MFA_REQUIRED","Bekreft med autentiseringsappen.");
  return {user,profile:profileView(row,Boolean(factor)),supabase,claims};
}
export type AuthenticatedSession=NonNullable<Awaited<ReturnType<typeof getAuthenticatedSession>>>;
export async function requireSession(options: {allowMfaPending?:boolean}={}) {const session=await getAuthenticatedSession(options);if(!session)throw new HttpError(401,"UNAUTHENTICATED","Logg inn for å fortsette.");return session;}
export function requireRecentIdentity(session:AuthenticatedSession,now=Date.now()) {
  const methods=session.claims.amr as {method:string;timestamp:number}[]|undefined;
  if(!methods?.some(item=>["otp","totp","mfa/totp"].includes(item.method) && item.timestamp*1000<=now+30000 && now-item.timestamp*1000<=10*60*1000)) throw new HttpError(403,"RECENT_AUTH_REQUIRED","Bekreft identiteten på nytt med en ny kode.");
}
export function webMcpAvailable(hostname: string) {
  return isLoopbackHostname(hostname) || hostname.toLowerCase() === "lifehint.thr.dev";
}
export async function sessionView(session:AuthenticatedSession|null, hostname = ""):Promise<SessionView> {
  const capabilities={openai:Boolean(process.env.OPENAI_API_KEY),garmin:false,frost:Boolean(process.env.FROST_CLIENT_ID)};
  if(!session)return {user:null,profile:null,capabilities,budget:null};
  const factors=await getDb()`select id,friendly_name from auth.mfa_factors where user_id=${session.user.id} and status='verified'`;
  const mfa={required:session.profile.mfaEnabled&&session.claims.aal!=="aal2",factors:factors.map(f=>({id:String(f.id),label:String(f.friendly_name??"Autentiseringsapp")}))};
  if(mfa.required)return {user:{id:session.user.id,email:session.user.email??""},profile:session.profile,capabilities:{...capabilities,garmin:false},budget:null,mfa};
  const [connection]=await getDb()`select id from private.connections where user_id=${session.user.id} and provider='garmin' and status='connected'`;
  capabilities.garmin=Boolean(connection);
  const month=new Date().toISOString().slice(0,7);
  const [budget]=await getDb()`select * from private.budget_months where user_id=${session.user.id} and month=${month+"-01"}`;
  return {user:{id:session.user.id,email:session.user.email??""},profile:session.profile,capabilities:{...capabilities,...(webMcpAvailable(hostname) ? { webmcp: true } : {})},budget:{limitUsd:Number(budget?.limit_usd??10),spentUsd:Number(budget?.spent_usd??0),reservedUsd:Number(budget?.reserved_usd??0),month},mfa};
}
