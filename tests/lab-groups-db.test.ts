import {afterAll,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const session=vi.hoisted(()=>({userId:'',denied:false}));
vi.mock('../src/server/auth',()=>({requireSession:async()=>{if(session.denied)throw new HttpError(401,'UNAUTHENTICATED','Logg inn.');return {user:{id:session.userId},profile:{userId:session.userId,timeZone:'Europe/Oslo'}};}}));
import {getDb} from '../src/server/db';
import {HttpError} from '../src/server/validation';
import {assertTestDatabase} from '../scripts/local';
import {createLabGroup,renameLabGroup,setLabGroupOrder,listLabGroups} from '../src/server/lab-groups';
import {saveHealthRecord,getHealthRecord,reclassifyHealthRecordTx} from '../src/server/health-records';
import {getProfile} from '../src/server/repository';
import {exportAccount} from '../src/server/account';
import {handleApi} from '../src/server/api';
const target=process.env.LIFEHINT_TEST_DATABASE_URL;if(target)assertTestDatabase(target);
const request=()=>crypto.randomUUID(),users:string[]=[];let owner:string,other:string;
async function newOwner(){const id=request();users.push(id);const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id+'@synthetic.test'})`;await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;return id;}
beforeAll(()=>{if(target)process.env.DATABASE_URL=target;});
beforeEach(async()=>{if(target){owner=await newOwner();other=await newOwner();session.userId=owner;session.denied=false;}});
afterAll(async()=>{if(target){const db=getDb();for(const user of users)await db`delete from auth.users where id=${user}`;await db.end();}});
describe.skipIf(!target)('synthetic lab groups in isolated LifeHint database',()=>{
 it('preserves exact clinical facts and source identity; omitted group preserves, null clears, reclassification unlinks',async()=>{
  const group=await createLabGroup(owner,{name:'Syntetisk egengruppe',requestId:request()});
  const input={kind:'lab' as const,name:'Syntetisk IgE',notes:'Syntetisk kilde',value:'0,50',operator:'<',unit:'kU/L',date:null,labGroupId:group.id};
  const row=await saveHealthRecord(owner,input);expect(row.labGroupId).toBe(group.id);
  const changed=await saveHealthRecord(owner,{kind:'lab',name:row.name,notes:row.notes},row.id,row.revision);
  expect(changed).toMatchObject({value:'0,50',operator:'<',unit:'kU/L',labGroupId:group.id,source:row.source});expect(changed.revision).toBe(row.revision);
  const cleared=await saveHealthRecord(owner,{kind:'lab',name:row.name,notes:row.notes,labGroupId:null},row.id,row.revision);expect(cleared.labGroupId).toBeNull();expect(cleared.revision).toBe(2);
  const grouped=await saveHealthRecord(owner,input,row.id,cleared.revision);
  const moved=await getDb().begin(tx=>reclassifyHealthRecordTx(tx,owner,row.id,grouped.revision!,{kind:'condition',needsReview:false}));expect(moved.labGroupId).toBeNull();expect(moved.value).toBe('0,50');
  const detail=await getHealthRecord(owner,row.id);expect(detail.history[0].record.labGroupId).toBe(group.id);expect(detail.history.at(-1)?.record.labGroupId).toBeNull();
 });
 it('rejects foreign groups, lab-only violations and stale clinical membership; exposes only owned groups',async()=>{
  const group=await createLabGroup(owner,{name:'Syntetisk A',requestId:request()}),foreign=await createLabGroup(other,{name:'Syntetisk B',requestId:request()});
  await expect(saveHealthRecord(owner,{kind:'lab',name:'Syntetisk',notes:'',labGroupId:foreign.id})).rejects.toMatchObject({status:404});
  const row=await saveHealthRecord(owner,{kind:'lab',name:'Syntetisk',notes:'',labGroupId:group.id});
  await expect(getDb()`update public.clinical_records set lab_group_id=${foreign.id} where user_id=${owner} and id=${row.id}`).rejects.toMatchObject({code:'23503'});
  await expect(getDb()`update public.clinical_records set kind='condition' where user_id=${owner} and id=${row.id}`).rejects.toMatchObject({code:'23514'});
  await saveHealthRecord(owner,{kind:'lab',name:row.name,notes:'',labGroupId:null},row.id,row.revision);
  await expect(saveHealthRecord(owner,{kind:'lab',name:row.name,notes:'',labGroupId:group.id},row.id,row.revision)).rejects.toMatchObject({status:409});
  expect((await listLabGroups(other)).map(g=>g.id)).toEqual([foreign.id]);
  const view=await getProfile({userId:owner,timeZone:'Europe/Oslo',displayName:'Synthetic',isDemo:true,aiConsent:false,autoLog:false,mfaEnabled:false});expect(view.labGroups?.map(g=>g.id)).toEqual([group.id]);expect(view.labResults[0].labGroupId).toBeNull();expect(view.archive).toEqual([]);
 });
 it('serializes orders, appends new groups and keeps late retries from overwriting newer names/order',async()=>{
  const a=await createLabGroup(owner,{name:'Syntetisk A',requestId:request()}),b=await createLabGroup(owner,{name:'Syntetisk B',requestId:request()}),c=await createLabGroup(owner,{name:'Syntetisk C',requestId:request()});
  const first={groupIds:[c.id,a.id,b.id],expectedOrder:[a.id,b.id,c.id],requestId:request()};
  const ordered=await setLabGroupOrder(owner,first);expect(ordered.map(g=>g.id)).toEqual(first.groupIds);
  expect(await setLabGroupOrder(owner,first)).toEqual(ordered);
  await expect(setLabGroupOrder(owner,{...first,requestId:request()})).rejects.toMatchObject({status:409});
  await expect(setLabGroupOrder(owner,{...first,groupIds:[a.id,b.id,c.id]})).rejects.toMatchObject({code:'REQUEST_CONFLICT'});
  const rename={name:'Egendefinert navn',expectedRevision:ordered[0].revision,requestId:request()};const renamed=await renameLabGroup(owner,c.id,rename);expect(renamed.name).toBe(rename.name);
  await expect(renameLabGroup(owner,c.id,{...rename,requestId:request()})).rejects.toMatchObject({status:409});
  await renameLabGroup(owner,c.id,{name:'Nyeste navn',expectedRevision:renamed.revision,requestId:request()});expect((await renameLabGroup(owner,c.id,rename)).name).toBe('Nyeste navn');
  const d=await createLabGroup(owner,{name:'Syntetisk D',requestId:request()});expect((await setLabGroupOrder(owner,first)).map(g=>g.id)).toEqual([...first.groupIds,d.id]);
  const expectedOrder=[...first.groupIds,d.id];const races=await Promise.allSettled([[a.id,c.id,b.id,d.id],[d.id,c.id,a.id,b.id]].map(groupIds=>setLabGroupOrder(owner,{groupIds,expectedOrder,requestId:request()})));expect(races.filter(r=>r.status==='fulfilled')).toHaveLength(1);
 });
 it('receipts lab edits/creates and returns current data on uncertain late retries',async()=>{
  const group=await createLabGroup(owner,{name:'Syntetisk',requestId:request()}),input={kind:'lab' as const,name:'Syntetisk',notes:'',labGroupId:group.id};
  const key=request();const row=await saveHealthRecord(owner,input,undefined,undefined,key);expect((await saveHealthRecord(owner,input,undefined,undefined,key)).id).toBe(row.id);
  const changed=await saveHealthRecord(owner,{...input,labGroupId:null},row.id,row.revision,request());expect((await saveHealthRecord(owner,input,undefined,undefined,key)).labGroupId).toBeNull();
  await expect(saveHealthRecord(owner,{...input,notes:'Changed'},undefined,undefined,key)).rejects.toMatchObject({code:'REQUEST_CONFLICT'});expect(changed.revision).toBe(2);
 });
 it('exports groups/memberships, denies browser writes and cascades account deletion',async()=>{
  const group=await createLabGroup(owner,{name:'Syntetisk',requestId:request()});await saveHealthRecord(owner,{kind:'lab',name:'Syntetisk',notes:'',labGroupId:group.id});
  const exported=await exportAccount(owner);expect(exported.lab_result_groups).toEqual([expect.objectContaining({id:group.id})]);expect(exported.clinical_records).toEqual([expect.objectContaining({lab_group_id:group.id})]);
  const rows=await getDb().begin(async tx=>{await tx`set local role authenticated`;await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:other,role:'authenticated',aal:'aal2'})},true)`;return tx`select * from public.lab_result_groups where user_id=${owner}`;});expect(rows).toHaveLength(0);
  await expect(getDb().begin(async tx=>{await tx`set local role authenticated`;return tx`update public.lab_result_groups set name='Untrusted' where user_id=${owner}`;})).rejects.toMatchObject({code:'42501'});
  await getDb()`delete from public.profiles where user_id=${owner}`;expect(await getDb()`select * from public.lab_result_groups where user_id=${owner}`).toHaveLength(0);
 });
 it('validates authenticated same-origin routes and sends private responses',async()=>{
  const call=(path:string,method:string,payload?:unknown,origin='https://localhost:3008')=>handleApi(new Request(`https://localhost:3008/api/${path}`,{method,headers:{Origin:origin,'Content-Type':'application/json'},...(payload?{body:JSON.stringify(payload)}:{})}),path.split('/'));
  const created=await call('lab-result-groups','POST',{name:'Syntetisk',requestId:request()});expect(created.status).toBe(201);expect(created.headers.get('Cache-Control')).toContain('no-store');const group=(await created.json()).data;
  expect((await call('lab-result-groups/order','PATCH',{groupIds:[group.id],expectedOrder:[group.id],requestId:request()})).status).toBe(200);
  expect((await call(`lab-result-groups/${group.id}`,'PATCH',{name:'Nytt navn',expectedRevision:1,requestId:request()})).status).toBe(200);
  expect((await call('lab-result-groups','POST',{name:'Syntetisk',requestId:request(),userId:other})).status).toBe(400);
  expect((await call('lab-result-groups','POST',{name:'Syntetisk',requestId:request()},'https://foreign.synthetic.test')).status).toBe(403);session.denied=true;expect((await call('lab-result-groups','GET')).status).toBe(401);
 });
});
