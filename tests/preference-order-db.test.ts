import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { getProfile } from "../src/server/repository";
import { saveHealthPreferenceMetadata } from "../src/server/health-records";

const url=process.env.LIFEHINT_TEST_DATABASE_URL;
if(url){const target=new URL(url);if(!["localhost","127.0.0.1","[::1]"].includes(target.hostname)||target.port!=="55332"||target.pathname!=="/postgres")throw Error("Unsafe test target");}
const owner=crypto.randomUUID();
const profile={userId:owner,displayName:"Syntetisk",timeZone:"Europe/Oslo",isDemo:true,mfaEnabled:false,aiConsent:false,autoLog:false};
describe.skipIf(!url)("stable health preference ordering",()=>{
  beforeAll(async()=>{process.env.DATABASE_URL=url;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true)`;});
  afterAll(async()=>{const db=getDb();await db`delete from auth.users where id=${owner}`;await db.end();});
  it("uses a deterministic tie order for equally created records and retains it after metadata updates",async()=>{
    const db=getDb(),ids=Array.from({length:3},()=>crypto.randomUUID()).sort();
    for(const id of [...ids].reverse())await db`insert into public.clinical_records(id,user_id,kind,subtype,data,source_provider,external_id,created_at) values(${id},${owner},'preference','food',${db.json({name:'Syntetisk preferanse',notes:'',details:{}})},'manual',${id},'2026-01-01T12:00:00Z')`;
    const before=(await getProfile(profile)).preferences.map(item=>item.id);expect(before).toEqual(ids);
    await saveHealthPreferenceMetadata(owner,ids[0],{operation:"preference-metadata",expectedRevision:1,preferencePriority:"high"});
    expect((await getProfile(profile)).preferences.map(item=>item.id)).toEqual(before);
  });
});
