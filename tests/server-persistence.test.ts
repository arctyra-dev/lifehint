import { afterAll,beforeAll,describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { getDb } from "../src/server/db";
import { saveEntry,undoEntry } from "../src/server/repository";
import { claimNextJob,completeJob,enqueueJob,failJob,getJob,withActiveJob } from "../src/server/queue";
import { reserveBudget,settleBudget } from "../src/server/budget";
import { resolveCapture,undoCapture,deleteCapture } from "../src/server/captures";

const testUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(testUrl){const url=new URL(testUrl);if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55332"||url.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const userId=crypto.randomUUID(),otherId=crypto.randomUUID();
beforeAll(async()=>{if(!testUrl)return;process.env.DATABASE_URL=testUrl;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${userId},'authenticated','authenticated',${userId+'@synthetic.test'}),(${otherId},'authenticated','authenticated',${otherId+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${userId},true),(${otherId},true)`;});
afterAll(async()=>{if(!testUrl)return;const db=getDb();const jobs=await db`select message_id from private.jobs where user_id in (${userId},${otherId})`;for(const job of jobs)if(job.message_id)await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;await db`delete from auth.users where id in (${userId},${otherId})`;await db.end();});

async function claimSyntheticJob(jobId:string){
  const db=getDb();
  const [job]=await db`select message_id from private.jobs where user_id=${userId} and id=${jobId}`;
  await db`select pgmq.set_vt('lifehint_jobs'::text,${job.message_id}::bigint,0::integer)`;
  // PGMQ uses SKIP LOCKED. Read-lock unrelated test messages briefly so this
  // regression never claims, changes visibility or completes another fixture's job.
  return db.begin(async tx=>{
    await tx`select msg_id from pgmq.q_lifehint_jobs where msg_id<>${job.message_id}::bigint for update`;
    return claimNextJob();
  });
}

describe.skipIf(!testUrl)("persistent entries, queue and budget",()=>{
  it("terminalizes an exhausted owned capture and deletes only its temporary audio",async()=>{
    const db=getDb();
    const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status,transcript) values(${userId},'2026-10-12','day',${crypto.randomUUID()},'extracting','Syntetisk utskrift beholdes') returning id`;
    const [otherCapture]=await db`insert into public.captures(user_id,date,kind,request_id,status,transcript) values(${otherId},'2026-10-12','day',${crypto.randomUUID()},'extracting','Annen syntetisk utskrift') returning id`;
    for(const [owner,id] of [[userId,capture.id],[otherId,otherCapture.id]])await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${owner},${id},${Buffer.from('synthetic audio')},'audio/webm')`;
    const entry=await saveEntry(userId,{date:'2026-10-12',kind:'day',note:'Syntetisk journal skal bevares',factors:[],symptoms:[],rememberedLater:false,requestId:crypto.randomUUID()},'Europe/Oslo');
    const job=await enqueueJob(userId,'capture',{captureId:capture.id},crypto.randomUUID());
    await db`update private.jobs set status='running',attempts=5,lease_token=${crypto.randomUUID()},lease_until=now()-interval '1 minute' where user_id=${userId} and id=${job.id}`;
    expect(await claimSyntheticJob(job.id)).toBeNull();
    const [failed]=await db`select status,error,transcript from public.captures where user_id=${userId} and id=${capture.id}`;
    expect(failed.status).toBe('failed');
    expect(failed.error).toBe('Opptaket kunne ikke behandles. Prøv igjen med et nytt opptak.');
    expect(failed.transcript).toBe('Syntetisk utskrift beholdes');
    expect(await db`select id from private.capture_audio where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(0);
    expect(await db`select id from private.capture_audio where user_id=${otherId} and capture_id=${otherCapture.id}`).toHaveLength(1);
    const [unchanged]=await db`select status from public.captures where user_id=${otherId} and id=${otherCapture.id}`;expect(unchanged.status).toBe('extracting');
    const [journal]=await db`select note,revision from public.daily_entries where user_id=${userId} and id=${entry.id}`;expect(journal).toMatchObject({note:entry.note,revision:1});
    const [terminalJob]=await db`select status,lease_token,lease_until,message_id from private.jobs where user_id=${userId} and id=${job.id}`;
    expect(terminalJob).toMatchObject({status:'failed',lease_token:null,lease_until:null});
    expect(await db`select msg_id from pgmq.q_lifehint_jobs where msg_id=${terminalJob.message_id}::bigint`).toHaveLength(0);
  });
  it("propagates terminal failJob but leaves a retrying capture and its audio intact",async()=>{
    const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status,transcript) values(${userId},'2026-10-13','day',${crypto.randomUUID()},'transcribing','Syntetisk beholdt utskrift') returning id`;
    await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${userId},${capture.id},${Buffer.from('synthetic audio')},'audio/webm')`;
    const job=await enqueueJob(userId,'capture',{captureId:capture.id},crypto.randomUUID());
    const retry=await claimSyntheticJob(job.id);expect(retry?.id).toBe(job.id);
    await failJob(retry!,'Syntetisk intern feil som ikke skal vises i opptaket',0);
    const [waiting]=await db`select status,error from public.captures where user_id=${userId} and id=${capture.id}`;
    expect(waiting).toMatchObject({status:'transcribing',error:null});
    expect(await db`select id from private.capture_audio where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(1);
    const terminal=await claimSyntheticJob(job.id);expect(terminal?.attempts).toBe(2);
    await failJob(terminal!,'Syntetisk intern feil som ikke skal vises i opptaket');
    const [failed]=await db`select status,error,transcript,updated_at from public.captures where user_id=${userId} and id=${capture.id}`;
    expect(failed).toMatchObject({status:'failed',error:'Opptaket kunne ikke behandles. Prøv igjen med et nytt opptak.',transcript:'Syntetisk beholdt utskrift'});
    expect(await db`select id from private.capture_audio where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(0);
    await expect(failJob(terminal!,'Repeated terminal failure')).rejects.toMatchObject({code:'JOB_CANCELLED'});
    const [unchanged]=await db`select updated_at from public.captures where user_id=${userId} and id=${capture.id}`;expect(unchanged.updated_at).toEqual(failed.updated_at);
  });
  it("does not propagate an exhausted stale account or disconnected connection into a capture",async()=>{
    const db=getDb();
    for(const stale of ['account','connection'] as const){
      const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status) values(${userId},'2026-10-14','night',${crypto.randomUUID()},'queued') returning id`;
      await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${userId},${capture.id},${Buffer.from('synthetic audio')},'audio/webm')`;
      const provider=stale==='connection'?'synthetic_w3_connection':undefined;
      if(provider)await db`insert into private.connections(user_id,provider,status) values(${userId},${provider},'connected')`;
      const job=await enqueueJob(userId,'capture',{captureId:capture.id},crypto.randomUUID(),provider);
      await db`update private.jobs set attempts=5 where user_id=${userId} and id=${job.id}`;
      if(stale==='account')await db`update public.profiles set account_generation=account_generation+1 where user_id=${userId}`;
      else await db`update private.connections set generation=generation+1,status='disconnected' where user_id=${userId} and provider=${provider!}`;
      expect(await claimSyntheticJob(job.id)).toBeNull();
      const [unchanged]=await db`select status,error from public.captures where user_id=${userId} and id=${capture.id}`;expect(unchanged).toMatchObject({status:'queued',error:null});
      expect(await db`select id from private.capture_audio where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(1);
    }
  });
  it.each(['saved','needs_clarification','undone','failed'])("does not rewrite an already %s capture on job exhaustion",async status=>{
    const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status,error,transcript) values(${userId},'2026-10-15','day',${crypto.randomUUID()},${status},'Eksisterende syntetisk status','Syntetisk utskrift') returning id,updated_at`;
    await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${userId},${capture.id},${Buffer.from('synthetic audio')},'audio/webm')`;
    const job=await enqueueJob(userId,'capture',{captureId:capture.id},crypto.randomUUID());await db`update private.jobs set attempts=5 where user_id=${userId} and id=${job.id}`;
    expect(await claimSyntheticJob(job.id)).toBeNull();
    const [unchanged]=await db`select status,error,transcript,updated_at from public.captures where user_id=${userId} and id=${capture.id}`;
    expect(unchanged).toMatchObject({status,error:'Eksisterende syntetisk status',transcript:'Syntetisk utskrift'});expect(unchanged.updated_at).toEqual(capture.updated_at);
    expect(await db`select id from private.capture_audio where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(1);
  });
  it("never recreates a deleted capture or mutates a foreign capture referenced by a job payload",async()=>{
    const db=getDb();
    for(const target of ['deleted','foreign','invalid'] as const){
      const owner=target==='foreign'?otherId:userId;
      const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status) values(${owner},'2026-10-16','day',${crypto.randomUUID()},'extracting') returning id,updated_at`;
      await db`insert into private.capture_audio(user_id,capture_id,bytes,mime_type) values(${owner},${capture.id},${Buffer.from('synthetic audio')},'audio/webm')`;
      const job=await enqueueJob(userId,'capture',{captureId:target==='invalid'?'invalid-capture-id':capture.id},crypto.randomUUID());await db`update private.jobs set attempts=5 where user_id=${userId} and id=${job.id}`;
      if(target==='deleted')await db`delete from public.captures where user_id=${owner} and id=${capture.id}`;
      expect(await claimSyntheticJob(job.id)).toBeNull();
      const rows=await db`select status,updated_at from public.captures where user_id=${owner} and id=${capture.id}`;
      if(target==='deleted')expect(rows).toHaveLength(0);
      else {expect(rows[0]).toMatchObject({status:'extracting'});expect(rows[0].updated_at).toEqual(capture.updated_at);expect(await db`select id from private.capture_audio where user_id=${owner} and capture_id=${capture.id}`).toHaveLength(1);}
    }
  });
  it("does not deadlock message reclaim against an in-flight job completion",async()=>{
    const db=getDb();const job=await enqueueJob(userId,'synthetic_completion_race',{},crypto.randomUUID());const claimed=await claimSyntheticJob(job.id);expect(claimed?.id).toBe(job.id);
    let unlock!:()=>void;let locked!:()=>void;
    const release=new Promise<void>(resolve=>{unlock=resolve;});const acquired=new Promise<void>(resolve=>{locked=resolve;});
    const completion=withActiveJob(claimed!,async tx=>{locked();await release;await tx`update private.jobs set status='succeeded' where user_id=${userId} and id=${job.id}`;await tx`select pgmq.delete('lifehint_jobs'::text,${claimed!.messageId}::bigint)`;});
    await acquired;
    const [before]=await db`select read_ct from pgmq.q_lifehint_jobs where msg_id=${claimed!.messageId}::bigint`;
    const reclaim=claimSyntheticJob(job.id);
    let readCommitted=false;
    try {for(let attempt=0;attempt<30;attempt++){const [message]=await db`select read_ct from pgmq.q_lifehint_jobs where msg_id=${claimed!.messageId}::bigint`;if(Number(message?.read_ct)>Number(before.read_ct)){readCommitted=true;break;}await new Promise(resolve=>setTimeout(resolve,10));}}
    finally {unlock();}
    const [,reclaimed]=await Promise.all([completion,reclaim]);
    expect(readCommitted).toBe(true);expect(reclaimed).toBeNull();
    const [completed]=await db`select status from private.jobs where user_id=${userId} and id=${job.id}`;expect(completed.status).toBe('succeeded');
  });
  it("replays requests once, rejects stale edits and appends undo without erasing newer edits",async()=>{
    const input={date:"2026-10-01",kind:"day" as const,energy:3,note:"Syntetisk test",factors:[],symptoms:[],rememberedLater:false,requestId:crypto.randomUUID()};
    const first=await saveEntry(userId,input,"Europe/Oslo");
    expect(await saveEntry(userId,input,"Europe/Oslo")).toEqual(first);
    const second=await saveEntry(userId,{...input,energy:4,expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo");
    await expect(saveEntry(userId,{...input,energy:1,expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo")).rejects.toMatchObject({status:409,code:"REVISION_CONFLICT"});
    await expect(undoEntry(userId,first.id,1,crypto.randomUUID())).rejects.toMatchObject({status:409});
    await undoEntry(userId,second.id,2,crypto.randomUUID());
    const [row]=await getDb()`select energy,revision from public.daily_entries where user_id=${userId} and id=${first.id}`;
    expect(row).toMatchObject({energy:3,revision:3});
    const [count]=await getDb()`select count(*)::int as count from public.entry_revisions where user_id=${userId} and entry_id=${first.id}`;
    expect(count.count).toBe(3);
    const [foreignPlace]=await getDb()`insert into public.places(user_id,name,time_zone) values(${otherId},'Syntetisk fremmed sted','Europe/Oslo') returning id`;
    await expect(saveEntry(userId,{...input,date:"2026-10-02",placeId:foreignPlace.id,requestId:crypto.randomUUID()},"Europe/Oslo")).rejects.toMatchObject({code:"INVALID_PLACE"});
  });
  it("preserves entry place versions after coordinates change",async()=>{
    const db=getDb();const [place]=await db`insert into public.places(user_id,name,time_zone) values(${userId},'Syntetisk sted','Europe/Oslo') returning id`;
    const [v1]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},1,'{"timeZone":"Europe/Oslo","latitude":1}') returning id`;
    const input={date:"2026-10-03",kind:"night" as const,note:"",factors:[],symptoms:[],placeId:place.id,rememberedLater:false,requestId:crypto.randomUUID()};
    const first=await saveEntry(userId,input,"Europe/Oslo");
    await db`update public.places set version=2 where user_id=${userId} and id=${place.id}`;
    await db`insert into public.place_versions(user_id,place_id,version,data) values(${userId},${place.id},2,'{"timeZone":"Europe/Oslo","latitude":2}')`;
    await saveEntry(userId,{...input,note:"Ny syntetisk tekst",expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo");
    const [entry]=await db`select place_version_id from public.daily_entries where user_id=${userId} and id=${first.id}`;
    expect(entry.place_version_id).toBe(v1.id);
  });
  it("durably replays enqueue and prevents stale-generation job writes",async()=>{
    const requestId=crypto.randomUUID();const job=await enqueueJob(userId,"synthetic_test",{synthetic:true},requestId);
    expect((await enqueueJob(userId,"synthetic_test",{synthetic:true},requestId)).id).toBe(job.id);
    await expect(getJob(otherId,job.id)).rejects.toMatchObject({status:404});
    const claimed=await claimSyntheticJob(job.id);
    expect(claimed?.id).toBe(job.id);
    await getDb()`update public.profiles set account_generation=account_generation+1 where user_id=${userId}`;
    await expect(withActiveJob(claimed!,async tx=>{await tx`update public.profiles set display_name='must not persist' where user_id=${userId}`;})).rejects.toMatchObject({code:"JOB_CANCELLED"});
    await expect(completeJob(claimed!)).rejects.toMatchObject({code:"JOB_CANCELLED"});
    const [profile]=await getDb()`select display_name from public.profiles where user_id=${userId}`;expect(profile.display_name).toBe("");
  });
  it("atomically reserves concurrent costs and settles without double charging",async()=>{
    const results=await Promise.allSettled([reserveBudget(userId,crypto.randomUUID(),6),reserveBudget(userId,crypto.randomUUID(),6)]);
    expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
    const reservation=results.find(r=>r.status==="fulfilled");if(reservation?.status!=="fulfilled")throw new Error("Missing reservation");
    await settleBudget(userId,String(reservation.value),4);await settleBudget(userId,String(reservation.value),4);
    const [month]=await getDb()`select spent_usd,reserved_usd from private.budget_months where user_id=${userId}`;
    expect(Number(month.spent_usd)).toBe(4);expect(Number(month.reserved_usd)).toBe(0);
    await reserveBudget(userId,crypto.randomUUID(),6);
    await expect(reserveBudget(userId,crypto.randomUUID(),0.01)).rejects.toMatchObject({code:"BUDGET_EXCEEDED"});
  });
  it("saves clarified dates as atomic groups and undoes every group safely",async()=>{
    const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status,transcript) values(${userId},'2026-10-06','day',${crypto.randomUUID()},'needs_clarification','Syntetisk opptak') returning id`;
    const items=[{id:crypto.randomUUID(),type:"note" as const,date:"2026-10-06",kind:"day" as const,label:"Notat",value:"Syntetisk notat",status:"draft" as const,clarification:null},{id:crypto.randomUUID(),type:"factor" as const,date:"2026-10-05",kind:"night" as const,label:"Faktor",value:{code:"stress",label:"Stress",value:true},status:"draft" as const,clarification:null}];
    for(const item of items)await db`insert into public.capture_items(id,user_id,capture_id,data) values(${item.id},${userId},${capture.id},${db.json(item as never)})`;
    await resolveCapture(userId,capture.id,items.map(i=>({...i,status:"saved"})),crypto.randomUUID());
    const saved=await db`select * from public.daily_entries where user_id=${userId} and date in ('2026-10-05','2026-10-06') order by date`;
    expect(saved).toHaveLength(2);expect(saved[0].factors).toHaveLength(1);expect(saved[1].note).toBe("Syntetisk notat");
    await undoCapture(userId,capture.id,crypto.randomUUID());
    const undone=await db`select * from public.daily_entries where user_id=${userId} and date in ('2026-10-05','2026-10-06') order by date`;
    expect(undone.every(row=>row.revision===2&&row.note===""&&row.factors.length===0)).toBe(true);
    await deleteCapture(userId,capture.id);
    expect(await db`select id from public.capture_items where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(0);
  });
  it("refuses partial grouped undo after an unrelated edit and deletes transcript without deleting journal",async()=>{
    const db=getDb();const [capture]=await db`insert into public.captures(user_id,date,kind,request_id,status,transcript) values(${userId},'2026-10-08','day',${crypto.randomUUID()},'needs_clarification','Syntetisk opptak som skal slettes') returning id`;
    const items=["2026-10-08","2026-10-09"].map(date=>({id:crypto.randomUUID(),type:"note" as const,date,kind:"day" as const,label:"Notat",value:"Syntetisk journalfaktum",status:"draft" as const,clarification:null}));
    for(const item of items)await db`insert into public.capture_items(id,user_id,capture_id,data) values(${item.id},${userId},${capture.id},${db.json(item as never)})`;
    await resolveCapture(userId,capture.id,items.map(i=>({...i,status:"saved"})),crypto.randomUUID());
    await saveEntry(userId,{date:"2026-10-09",kind:"day",note:"Nyere syntetisk endring",factors:[],symptoms:[],rememberedLater:false,expectedRevision:1,requestId:crypto.randomUUID()},"Europe/Oslo");
    await expect(undoCapture(userId,capture.id,crypto.randomUUID())).rejects.toMatchObject({code:"REVISION_CONFLICT"});
    const [unchanged]=await db`select note,revision from public.daily_entries where user_id=${userId} and date='2026-10-08' and kind='day'`;
    expect(unchanged).toMatchObject({note:"Syntetisk journalfaktum",revision:1});
    await db`insert into public.ai_runs(user_id,capture_id,data) values(${userId},${capture.id},'{"transcript":"synthetic"}')`;
    await deleteCapture(userId,capture.id);
    expect(await db`select id from public.ai_runs where user_id=${userId} and capture_id=${capture.id}`).toHaveLength(0);
    expect(await db`select id from public.captures where user_id=${userId} and id=${capture.id}`).toHaveLength(0);
    expect(await db`select id from public.daily_entries where user_id=${userId} and date='2026-10-08' and kind='day'`).toHaveLength(1);
  });
  it("keeps source revisions while identical import replays preserve original known-at",async()=>{
    const db=getDb();const [raw]=await db`insert into public.raw_records(user_id,source_provider,external_id,data) values(${userId},'demo',${crypto.randomUUID()},'{"value":1}') returning id`;
    await db`update public.raw_records set data='{"value":2}',known_at=now() where user_id=${userId} and id=${raw.id}`;
    const [changed]=await db`select known_at from public.raw_records where user_id=${userId} and id=${raw.id}`;
    await db`update public.raw_records set data='{"value":2}',known_at=now() where user_id=${userId} and id=${raw.id}`;
    const revisions=await db`select * from public.source_revisions where user_id=${userId} and record_id=${raw.id}`;
    expect(revisions).toHaveLength(1);expect(revisions[0].before_record.data.value).toBe(1);expect(revisions[0].after_record.data.value).toBe(2);
    const [replayed]=await db`select known_at from public.raw_records where user_id=${userId} and id=${raw.id}`;
    expect(replayed.known_at).toEqual(changed.known_at);
  });
  it("ignores nested SourceRef ingestion timestamp changes but audits meaningful source updates",async()=>{
    const db=getDb();
    const original={provider:"demo",importedAt:"2026-10-01T10:00:00Z",knownAt:"2026-10-01T10:00:00Z"};
    const repeated={...original,importedAt:"2026-10-02T10:00:00Z",knownAt:"2026-10-02T10:00:00Z"};
    const [metric]=await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone,imported_at,known_at) values(${userId},'2026-10-10','synthetic',1,'count',${db.json(original)},'demo',${crypto.randomUUID()},'Europe/Oslo','2026-10-01T10:00:00Z','2026-10-01T10:00:00Z') returning *`;
    await db`update public.daily_metrics set source=${db.json(repeated)},imported_at=now(),known_at=now() where user_id=${userId} and id=${metric.id}`;
    const [replayed]=await db`select source,known_at,imported_at from public.daily_metrics where user_id=${userId} and id=${metric.id}`;
    expect(replayed.source).toEqual(original);expect(replayed.known_at).toEqual(metric.known_at);expect(replayed.imported_at).toEqual(metric.imported_at);
    expect(await db`select id from public.source_revisions where user_id=${userId} and record_id=${metric.id}`).toHaveLength(0);
    const [clinical]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${userId},'goal',${db.json({name:"Syntetisk mål",source:original})},'demo',${crypto.randomUUID()}) returning id`;
    await db`update public.clinical_records set data=${db.json({name:"Syntetisk mål",source:repeated})},known_at=now() where user_id=${userId} and id=${clinical.id}`;
    const [clinicalReplay]=await db`select data from public.clinical_records where user_id=${userId} and id=${clinical.id}`;
    expect(clinicalReplay.data.source).toEqual(original);
    expect(await db`select id from public.source_revisions where user_id=${userId} and record_id=${clinical.id}`).toHaveLength(0);
    await db`update public.daily_metrics set value=2,source=${db.json(repeated)} where user_id=${userId} and id=${metric.id}`;
    expect(await db`select id from public.source_revisions where user_id=${userId} and record_id=${metric.id}`).toHaveLength(1);
  });
});
