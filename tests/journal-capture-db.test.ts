import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import {getDb} from "../src/server/db";
import {createCapture,getCapture,undoCapture} from "../src/server/captures";
import {saveEntry} from "../src/server/repository";
import type {EntryInput} from "../src/contracts";
import {savePlace} from "../src/server/places";
import {mergeJournalSuggestion} from "../src/domain/journal-draft";
import {jsonEqual} from "../src/lib/json-equal";
const url=process.env.LIFEHINT_TEST_DATABASE_URL;
if(url){const p=new URL(url);if(p.hostname!=="127.0.0.1"||p.port!=="55332"||p.pathname!=="/postgres")throw Error("Refusing non-LifeHint test database");}
const owner=crypto.randomUUID(),other=crypto.randomUUID();
beforeAll(async()=>{if(!url)return;process.env.DATABASE_URL=url;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;await db`insert into public.profiles(user_id,ai_consent,auto_log,is_demo) values(${owner},true,true,false),(${other},true,true,false)`;});
afterAll(async()=>{if(!url)return;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${owner},${other})`;for(const j of jobs)if(j.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${j.message_id}::bigint)`;await db`delete from auth.users where id in (${owner},${other})`;await db.end();});
async function capture(date:string){
  const result=await createCapture(owner,{text:"Syntetisk test",date,kind:"night",mode:"draft",requestId:crypto.randomUUID()} as Parameters<typeof createCapture>[1]);
  const id=crypto.randomUUID();
  const item={id,type:"factor",date,kind:"night",label:"Toalettbesøk",value:{code:"night_toilet",label:"Toalettbesøk",value:true},status:"draft",clarification:null};
  await getDb()`update public.captures set status='needs_clarification' where user_id=${owner} and id=${result.id}`;
  await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${id},${owner},${result.id},${getDb().json(item)})`;
  return {captureId:result.id,itemId:id};
}
function input(date:string,ref:{captureId:string;itemId:string}):EntryInput{return {date,kind:"night",quality:3,note:"Syntetisk kort notat",factors:[{code:"night_toilet",label:"Toalettbesøk",value:true}],symptoms:[],placeId:null,rememberedLater:true,expectedRevision:0,requestId:crypto.randomUUID(),captureRefs:[{captureId:ref.captureId,itemIds:[ref.itemId]}]} as EntryInput;}
describe.skipIf(!url)("atomic journal draft acceptance",()=>{
 it("marks accepted suggestions with the same entry and supports receipt undo and retry",async()=>{
  const ref=await capture("2026-10-11"),body=input("2026-10-11",ref);
  const saved=await saveEntry(owner,body,"Europe/Oslo");
  expect((await getCapture(owner,ref.captureId)).items[0]).toMatchObject({status:"saved",recordId:saved.id});
  expect((await saveEntry(owner,body,"Europe/Oslo")).revision).toBe(saved.revision);
  await undoCapture(owner,ref.captureId,crypto.randomUUID());
  const [row]=await getDb()`select note,factors from public.daily_entries where user_id=${owner} and id=${saved.id}`;
  expect(row).toMatchObject({note:"",factors:[]});
 });
 it("rejects a suggestion belonging to another owner",async()=>{
  const ref=await capture("2026-10-12");
  await expect(saveEntry(other,input("2026-10-12",ref),"Europe/Oslo")).rejects.toMatchObject({status:404});
  expect(await getDb()`select id from public.daily_entries where user_id=${other} and date='2026-10-12'`).toHaveLength(0);
 });
 it("rejects date mismatch atomically without writing the entry",async()=>{
  const ref=await capture("2026-10-13");
  await expect(saveEntry(owner,input("2026-10-14",ref),"Europe/Oslo")).rejects.toMatchObject({status:409});
  expect(await getDb()`select id from public.daily_entries where user_id=${owner} and date='2026-10-14'`).toHaveLength(0);
 });
 it("does not claim a factor was saved if the draft no longer contains it",async()=>{
  const ref=await capture("2026-10-15");
  await expect(saveEntry(owner,{...input("2026-10-15",ref),factors:[]},"Europe/Oslo")).rejects.toMatchObject({status:409});
 });
 it("accepts remaining suggestions after a partial save but rejects an unrelated later edit",async()=>{
  const ref=await capture("2026-10-16"),symptomId=crypto.randomUUID();
  const symptom={code:"synthetic_symptom",label:"Syntetisk symptom",severity:2};
  await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${symptomId},${owner},${ref.captureId},${getDb().json({id:symptomId,type:"symptom",date:"2026-10-16",kind:"night",label:symptom.label,value:symptom,status:"draft",clarification:null})})`;
  const first=await saveEntry(owner,input("2026-10-16",ref),"Europe/Oslo");
  const second=await saveEntry(owner,{...input("2026-10-16",ref),expectedRevision:first.revision,requestId:crypto.randomUUID(),symptoms:[symptom],captureRefs:[{captureId:ref.captureId,itemIds:[symptomId]}]},"Europe/Oslo");
  expect(second.revision).toBe(2);expect((await getCapture(owner,ref.captureId)).items.every(i=>i.status==="saved")).toBe(true);
  const extraId=crypto.randomUUID();
  await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${extraId},${owner},${ref.captureId},${getDb().json({id:extraId,type:"energy",date:"2026-10-16",kind:"night",label:"Syntetisk vurdering",value:4,status:"draft",clarification:null})})`;
  const unrelated=await saveEntry(owner,{...input("2026-10-16",ref),expectedRevision:2,requestId:crypto.randomUUID(),note:"Syntetisk ekstern rettelse",captureRefs:[]},"Europe/Oslo");
  await expect(saveEntry(owner,{...input("2026-10-16",ref),expectedRevision:unrelated.revision,requestId:crypto.randomUUID(),quality:4,captureRefs:[{captureId:ref.captureId,itemIds:[extraId]}]},"Europe/Oslo")).rejects.toMatchObject({status:409});
 });
 it("saves an explicitly reviewed place suggestion in the newly selected server timezone",async()=>{
  const ref=await capture("2026-10-17");
  const place=await savePlace(owner,{name:"Syntetisk offentlig teststed",latitude:40.71,longitude:-74.01,favorite:false});
  const placeItemId=crypto.randomUUID();
  await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${placeItemId},${owner},${ref.captureId},${getDb().json({id:placeItemId,type:"place",date:"2026-10-17",kind:"night",label:"Syntetisk sted",value:place.id,status:"draft",clarification:null})})`;
  const saved=await saveEntry(owner,{...input("2026-10-17",ref),placeId:place.id,captureRefs:[{captureId:ref.captureId,itemIds:[ref.itemId,placeItemId]}]},"Europe/Oslo");
  expect(saved.placeId).toBe(place.id);expect(saved.timeZone).toBe("America/New_York");expect(saved.date).toBe("2026-10-17");
 });
 it("compares JSONB factor values structurally when a unit changes property order",async()=>{
  const ref=await capture("2026-10-18");
  const factor={code:"night_toilet",label:"Toalettbesøk",value:2,unit:"ganger"};
  await getDb()`update public.capture_items set data=jsonb_set(data,'{value}',${getDb().json(factor)}) where user_id=${owner} and id=${ref.itemId}`;
  const symptomId=crypto.randomUUID(),symptom={code:"synthetic",label:"Syntetisk symptom",severity:2,notes:"Syntetisk detalj"};
  await getDb()`insert into public.capture_items(id,user_id,capture_id,data) values(${symptomId},${owner},${ref.captureId},${getDb().json({id:symptomId,type:"symptom",date:"2026-10-18",kind:"night",label:symptom.label,value:symptom,status:"draft",clarification:null})})`;
  const original={energy:null,quality:null,note:"",factors:[],symptoms:[],placeId:null};
  let draft=original as Parameters<typeof mergeJournalSuggestion>[0];
  const proposed=(await getCapture(owner,ref.captureId)).items;
  for(const suggestion of proposed){draft=mergeJournalSuggestion(draft,original,suggestion).draft;const present=suggestion.type==="factor"?draft.factors:draft.symptoms;expect(present.some(value=>jsonEqual(value,suggestion.value))).toBe(true);}
  const saved=await saveEntry(owner,{...input("2026-10-18",ref),factors:draft.factors,symptoms:draft.symptoms,captureRefs:[{captureId:ref.captureId,itemIds:proposed.map(i=>i.id)}]},"Europe/Oslo");
  expect(saved.factors[0]).toMatchObject(factor);expect(saved.symptoms[0]).toMatchObject(symptom);expect((await getCapture(owner,ref.captureId)).items.every(i=>i.status==="saved")).toBe(true);
  await undoCapture(owner,ref.captureId,crypto.randomUUID());const [restored]=await getDb()`select factors,symptoms from public.daily_entries where user_id=${owner} and id=${saved.id}`;expect(restored).toMatchObject({factors:[],symptoms:[]});
 });
});
