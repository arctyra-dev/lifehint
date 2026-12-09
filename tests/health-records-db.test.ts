import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { saveHealthRecord,getHealthRecord,saveHealthPreferenceMetadata } from "../src/server/health-records";

// All records and owners below are independent synthetic fixtures.
const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55332"||url.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),other=crypto.randomUUID();
beforeAll(async()=>{if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;});
afterAll(async()=>{if(!testUrl)return;const db=getDb();await db`delete from auth.users where id in (${owner},${other})`;await db.end();});
describe.skipIf(!testUrl)("health records in isolated LifeHint database",()=>{
  it("revises a lab reference without changing its measured result or source", async () => {
    const initial = await saveHealthRecord(owner, { kind: "lab", name: "Syntetisk referanseprøve", value: "0,12", unit: "syntetisk enhet", operator: null, notes: "Syntetisk kildenotat" });
    const revised = await saveHealthRecord(owner, { kind: "lab", name: initial.name, notes: "", referenceRange: "< 0,45 syntetisk enhet" }, initial.id, initial.revision);
    expect(revised).toMatchObject({ value: initial.value, unit: initial.unit, operator: initial.operator, source: { externalId: initial.source.externalId }, notes: "", referenceRange: "< 0,45 syntetisk enhet" });
    const detail = await getHealthRecord(owner, initial.id);
    expect(detail.history[0].record).toMatchObject({ notes: "Syntetisk kildenotat", value: initial.value });
    expect(detail.history[0].record.referenceRange).toBeUndefined();
    expect(detail.record.referenceRange).toBe(revised.referenceRange);
  });
  it("preserves source originals and omitted facts, clears only explicit fields and keeps old snapshots",async()=>{
    const db=getDb();const externalId=crypto.randomUUID();
    const original={severity:"synthetic legacy",started_on:"unknown synthetic date"};
    const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'condition',${db.json({name:"Syntetisk tilstand",notes:"",details:{original},source:{provider:"prototype",externalId}})},'prototype',${externalId}) returning id`;
    const saved=await saveHealthRecord(owner,{kind:"condition",name:"Syntetisk tilstand",notes:"",severity:"Lett",frequency:"Ukentlig",startedOn:"2026-01-02",stoppedOn:"2026-02-01"},row.id,1);
    expect(saved.details).toMatchObject({original,severity:"Lett",frequency:"Ukentlig",startedOn:"2026-01-02",stoppedOn:"2026-02-01"});
    await expect(saveHealthRecord(owner,{kind:"condition",name:saved.name,notes:"",stoppedOn:"2026-01-01"},row.id,saved.revision)).rejects.toThrow();
    const cleared=await saveHealthRecord(owner,{kind:"condition",name:saved.name,notes:"Nytt syntetisk notat",severity:null,startedOn:null},row.id,saved.revision);
    expect(cleared.details).toMatchObject({original,severity:null,startedOn:null,stoppedOn:"2026-02-01",frequency:"Ukentlig"});
    await expect(saveHealthRecord(other,{kind:"condition",name:saved.name,notes:"",severity:"Annet"},row.id,cleared.revision)).rejects.toMatchObject({status:404});
    await expect(saveHealthRecord(owner,{kind:"condition",name:saved.name,notes:"",severity:"Annet"},row.id,saved.revision)).rejects.toMatchObject({status:409});
    const detail=await getHealthRecord(owner,row.id);expect(detail.history[0].record.details).toEqual({original});expect(detail.history[1].record.details).toMatchObject({severity:"Lett",startedOn:"2026-01-02"});
    const unchanged=await saveHealthRecord(owner,{kind:"condition",name:cleared.name,notes:cleared.notes},row.id,cleared.revision);expect(unchanged.revision).toBe(cleared.revision);
  });
  it("does not trust a raw source JSON reviewed mapping in the detail response",async()=>{
    const db=getDb(),externalId=crypto.randomUUID();
    const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name:"Syntetisk kilde",notes:"",reviewedMapping:{kind:"symptom-definition",definitionId:crypto.randomUUID()},source:{provider:"prototype",externalId}})},'prototype',${externalId}) returning id`;
    expect((await getHealthRecord(owner,row.id)).record.reviewedMapping).toBeUndefined();
  });
  it("updates only explicit preference metadata with ownership, revisions and reconstructable snapshots",async()=>{
    const db=getDb();const source={provider:"prototype",externalId:crypto.randomUUID()};
    const [row]=await db`insert into public.clinical_records(user_id,kind,subtype,data,source_provider,external_id,needs_review,import_conflict) values(${owner},'preference','food',${db.json({name:"Syntetisk matpreferanse",notes:"Uendret syntetisk notat",date:null,source,details:{original:{synthetic:true},priority:7}})},'prototype',${source.externalId},true,${db.json({kind:"preference",data:{name:"Syntetisk kildeforslag"}})}) returning *`;
    const saved=await saveHealthPreferenceMetadata(owner,row.id,{operation:"preference-metadata",expectedRevision:1,preferenceStance:"avoid"});
    expect(saved).toMatchObject({revision:2,needsReview:true,name:row.data.name,notes:row.data.notes,source,details:{preferenceStance:"avoid",original:{synthetic:true},priority:7}});
    const [unchanged]=await db`select import_conflict,source_provider,external_id from public.clinical_records where user_id=${owner} and id=${row.id}`;
    expect(unchanged).toEqual({import_conflict:row.import_conflict,source_provider:row.source_provider,external_id:row.external_id});
    await expect(saveHealthPreferenceMetadata(other,row.id,{operation:"preference-metadata",expectedRevision:2,preferencePriority:"high"})).rejects.toMatchObject({status:404});
    await expect(saveHealthPreferenceMetadata(owner,row.id,{operation:"preference-metadata",expectedRevision:1,preferencePriority:"high"})).rejects.toMatchObject({status:409});
    const detail=await getHealthRecord(owner,row.id);expect(detail.history.at(-1)?.record.details).toMatchObject({preferenceStance:"avoid"});expect(detail.history[0].record.details).not.toHaveProperty("preferenceStance");
    const cleared=await saveHealthPreferenceMetadata(owner,row.id,{operation:"preference-metadata",expectedRevision:2,preferenceStance:null,preferencePriority:"low"});expect(cleared.details).toMatchObject({preferenceStance:null,preferencePriority:"low"});
    const goal=await saveHealthRecord(owner,{kind:"goal",name:"Syntetisk treningsmål",notes:"",goalCategory:"training"});expect(goal.details?.goalCategory).toBe("training");
    await expect(saveHealthPreferenceMetadata(owner,goal.id,{operation:"preference-metadata",expectedRevision:1,preferencePriority:"high"})).rejects.toMatchObject({status:400});
  });
  it("exposes an import proposal only in owned detail and keeps it until explicit review",async()=>{
    const db=getDb();const source={provider:"prototype",externalId:crypto.randomUUID()};
    const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id,manual_override,needs_review,import_conflict) values(${owner},'condition',${db.json({name:"Syntetisk manuell rettelse",notes:"",source})},'prototype',${source.externalId},true,true,${db.json({kind:"lab",data:{name:"Syntetisk importforslag",notes:"Foreslått kilde",source}})}) returning id`;
    const detail=await getHealthRecord(owner,row.id);expect(detail).toMatchObject({pendingImport:{record:{kind:"lab",name:"Syntetisk importforslag"}}});
    const changed=await saveHealthRecord(owner,{kind:"condition",name:"Syntetisk manuell rettelse",notes:"Et uavhengig notat",needsReview:false},row.id,1);
    expect(changed.needsReview).toBe(true);expect((await getHealthRecord(owner,row.id)).pendingImport).not.toBeNull();
    const reviewed=await saveHealthRecord(owner,{kind:"condition",name:changed.name,notes:changed.notes,reviewedImportConflict:true},row.id,changed.revision);
    expect(reviewed.needsReview).toBe(false);expect((await getHealthRecord(owner,row.id)).pendingImport).toBeNull();
  });
  it("does not manufacture a revision when only imported source timestamps are replayed",async()=>{
    const db=getDb();const source={provider:"prototype",externalId:crypto.randomUUID(),importedAt:"2026-01-01T00:00:00Z",knownAt:"2026-01-01T00:00:00Z"};
    const data={name:"Syntetisk uendret",notes:"",source};
    const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'goal',${db.json(data)},'prototype',${source.externalId}) returning id,revision,known_at`;
    const [after]=await db`update public.clinical_records set data=${db.json({...data,source:{...source,importedAt:"2026-02-01T00:00:00Z",knownAt:"2026-02-01T00:00:00Z"}})} where user_id=${owner} and id=${row.id} returning revision,known_at`;
    expect(after).toEqual({revision:row.revision,known_at:row.known_at});
  });
  it("requires matching owner for read and update; browser RLS isolates records",async()=>{
    const row=await saveHealthRecord(owner,{kind:"goal",name:"Syntetisk mål",notes:""});
    await expect(getHealthRecord(other,row.id)).rejects.toMatchObject({status:404});
    await expect(saveHealthRecord(other,{kind:"goal",name:"Feil eier",notes:""},row.id,row.revision)).rejects.toMatchObject({status:404});
    const rows=await getDb().begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:other,role:"authenticated",aal:"aal2"})},true)`;return tx`select id from public.clinical_records where id=${row.id}`;});
    expect(rows).toHaveLength(0);
  });
  it("allows one concurrent editor and reconstructs before-value and known-at",async()=>{
    const row=await saveHealthRecord(owner,{kind:"lab",name:"Syntetisk prøve",notes:"",value:"spor",operator:"<",unit:null,date:null});
    const results=await Promise.allSettled(["a","b"].map(name=>saveHealthRecord(owner,{kind:"lab",name,notes:"",value:3,operator:"<",unit:null,date:null},row.id,row.revision)));
    expect(results.filter(result=>result.status==="fulfilled")).toHaveLength(1);
    expect(results.find(result=>result.status==="rejected")).toMatchObject({reason:{status:409}});
    const detail=await getHealthRecord(owner,row.id);expect(detail.record.revision).toBe(2);
    expect(detail.history).toHaveLength(2);expect(detail.history[0]).toMatchObject({revision:1,knownAt:row.source.knownAt,record:{name:"Syntetisk prøve",value:"spor",unit:null,date:null}});
    const [audit]=await getDb()`select before_record,after_record from public.source_revisions where user_id=${owner} and record_id=${row.id} and record_table='clinical_records'`;
    expect(audit.before_record.revision).toBe(1);expect(audit.after_record.revision).toBe(detail.record.revision);
    expect(detail.record.source.externalId).toBe(row.source.externalId);
  });
  it("preserves legacy raw data and source identity on correction",async()=>{
    const db=getDb();const source={provider:"prototype",externalId:crypto.randomUUID()};
    const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'regimen',${db.json({name:"Syntetisk gammel",notes:"",source,details:{original:{synthetic:true}},date:null})},'prototype',${source.externalId}) returning id`;
    const legacy=await getHealthRecord(owner,row.id);expect(legacy.record.needsReview).toBe(true);
    const corrected=await saveHealthRecord(owner,{kind:"regimen",subtype:"supplement",name:"Syntetisk rettet",notes:"",dose:null,unit:null,frequency:null},row.id,1);
    expect(corrected).toMatchObject({subtype:"supplement",revision:2,needsReview:false,details:{original:{synthetic:true},dose:null},source});
    await expect(db`update public.clinical_records set external_id='changed' where user_id=${owner} and id=${row.id}`).rejects.toThrow();
  });
});
