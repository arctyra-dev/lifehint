import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { makeHealthReconciliationPlan,applyHealthReconciliation } from "../scripts/reconcile-health-profile";
import { saveHealthRecord } from "../src/server/health-records";

// Synthetic owners and content only; all mutation is confined to isolated55332.
const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55332"||url.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),other=crypto.randomUUID();
beforeAll(async()=>{if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;});
afterAll(async()=>{if(!testUrl)return;const db=getDb();await db`delete from auth.users where id in (${owner},${other})`;await db.end();});
async function reviewedPlan(){const db=getDb();const plan=makeHealthReconciliationPlan(owner,await db`select * from public.clinical_records where user_id=${owner} order by id`);plan.reviewed=true;for(const change of plan.changes)change.reviewed=true;return plan;}
describe.skipIf(!testUrl)("atomic reviewed health reconciliation",()=>{
  it("keeps skipped unreviewed rows unchanged while preflighting their revisions and membership",async()=>{
    const db=getDb();const records:Array<{id:string}>=[];
    for(const name of ["Syntetisk allergiprøve","Syntetisk ukjent helsedetalj"]){const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${other},'archive',${db.json({name,notes:"",source:{provider:"demo"}})},'demo',${crypto.randomUUID()}) returning *`;records.push({id:String(row.id)});}
    const planForOther=async()=>{const plan=makeHealthReconciliationPlan(other,await db`select * from public.clinical_records where user_id=${other} order by id`);plan.reviewed=true;for(const change of plan.changes)if(change.id===records[0].id)change.reviewed=true;return plan;};
    const stale=await planForOther();
    await db`update public.clinical_records set data=jsonb_set(data,'{notes}','"Syntetisk senare endring"') where user_id=${other} and id=${records[1].id}`;
    await expect(applyHealthReconciliation(db,other,stale)).rejects.toThrow();
    const beforeMembershipChange=await planForOther();
    await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${other},'archive',${db.json({name:"Syntetisk ny ukjent rad",notes:"",source:{provider:"demo"}})},'demo',${crypto.randomUUID()})`;
    await expect(applyHealthReconciliation(db,other,beforeMembershipChange)).rejects.toThrow();
    const plan=await planForOther();
    const skippedBefore=await db`select * from public.clinical_records where user_id=${other} and id<>${records[0].id} order by id`;
    const result=await applyHealthReconciliation(db,other,plan);expect(result.moves).toHaveLength(1);
    expect((await db`select kind from public.clinical_records where user_id=${other} and id=${records[0].id}`)[0].kind).toBe("lab");
    expect(await db`select * from public.clinical_records where user_id=${other} and id<>${records[0].id} order by id`).toEqual(skippedBefore);
  });
  it("rejects every move if one revision changed, then preserves identities and source on apply/replay",async()=>{
    const db=getDb();const originals=[];
    for(const name of ["Syntetisk allergiprøve","Vitamin D kosttilskudd"]){const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name,notes:"",source:{provider:"demo"},details:{original:{synthetic:true,name}}})},'demo',${crypto.randomUUID()}) returning *`;originals.push(row);}
    const stale=await reviewedPlan();
    const last=originals[1];await saveHealthRecord(owner,{kind:"archive",name:last.data.name,notes:"Syntetisk endring",needsReview:true},last.id,1);
    await expect(applyHealthReconciliation(db,owner,stale)).rejects.toThrow();
    expect((await db`select kind from public.clinical_records where user_id=${owner} and id=${originals[0].id}`)[0].kind).toBe("archive");
    const current=await reviewedPlan();const before=await db`select id,data,source_provider,external_id from public.clinical_records where user_id=${owner} order by id`;
    const result=await applyHealthReconciliation(db,owner,current);expect(result).toMatchObject({count:2,replayed:false});
    expect(await db`select id,data,source_provider,external_id from public.clinical_records where user_id=${owner} order by id`).toEqual(before);
    expect(await applyHealthReconciliation(db,owner,current)).toMatchObject({replayed:true});
    const altered=structuredClone(current);altered.changes[0].proposal.needsReview=true;await expect(applyHealthReconciliation(db,owner,altered)).rejects.toThrow();
    await expect(applyHealthReconciliation(db,other,current)).rejects.toThrow();
  });
});
