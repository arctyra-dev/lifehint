import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
vi.mock('server-only',()=>({}));
import { assertTestDatabase } from '../scripts/local';

// Independent synthetic users and source text; never use private imports.
const target=process.env.LIFEHINT_TEST_DATABASE_URL;
function assertExactTarget(url:string){assertTestDatabase(url);const parsed=new URL(url);if(!['postgres:','postgresql:'].includes(parsed.protocol)||parsed.hostname!=='127.0.0.1'||parsed.search||parsed.hash)throw new Error('Refusing unexpected test database URL');}
if(target)assertExactTarget(target);
const owner=crypto.randomUUID(),other=crypto.randomUUID();
type ContainerInspection={Name?:string;State?:{Running?:boolean};NetworkSettings?:{Ports?:Record<string,{HostIp?:string;HostPort?:string}[]|null>;Networks?:Record<string,unknown>}};
function assertTestContainer(container:ContainerInspection){
 const bindings=container.NetworkSettings?.Ports?.['5432/tcp'];
 if(container.Name!=='/supabase_db_lifehint-test'||container.State?.Running!==true||!Object.hasOwn(container.NetworkSettings?.Networks??{},'lifehint-test')||!Array.isArray(bindings)||bindings.length!==1||bindings[0].HostIp!=='127.0.0.1'||bindings[0].HostPort!=='55332')throw new Error('Refusing unexpected LifeHint test container identity or binding');
}
function assertLocalDocker(host:string,override:string|undefined){
 if(override||!(/^npipe:\/\/\/\/\.\/pipe\/[^/]+$/i.test(host)||/^unix:\/\/\/[^\s]+$/.test(host)))throw new Error('Refusing non-local or overridden Docker endpoint');
}
function verifyTestProject(){
 if(process.env.DOCKER_HOST)throw new Error('Refusing overridden Docker endpoint');
 const options={encoding:'utf8' as const,stdio:['ignore','pipe','ignore'] as ['ignore','pipe','ignore'],windowsHide:true};
 const context=execFileSync('docker',['context','show'],options).trim();
 const host=execFileSync('docker',['context','inspect',context,'--format','{{.Endpoints.docker.Host}}'],options).trim();
 assertLocalDocker(host,process.env.DOCKER_HOST);
 // Read-only inspection is repeated before cleanup. Container replacement between
 // inspection and SQL remains a TOCTOU risk without a database-internal marker.
 const raw=execFileSync('docker',['inspect','supabase_db_lifehint-test','--format','{{json .}}'],{encoding:'utf8',stdio:['ignore','pipe','ignore'],windowsHide:true});
 assertTestContainer(JSON.parse(raw) as ContainerInspection);
}
let fixturesCreated=false;
let getDb:typeof import('../src/server/db').getDb;
let exportAccount:typeof import('../src/server/account').exportAccount;
let saveHealthRecord:typeof import('../src/server/health-records').saveHealthRecord;
beforeAll(async()=>{if(!target)return;verifyTestProject();process.env.DATABASE_URL=target;vi.resetModules();({getDb}=await import('../src/server/db'));({exportAccount}=await import('../src/server/account'));({saveHealthRecord}=await import('../src/server/health-records'));const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'}),(${other},'authenticated','authenticated',${other+'@synthetic.test'})`;fixturesCreated=true;await db`insert into public.profiles(user_id,is_demo) values(${owner},true),(${other},true)`;});
afterAll(async()=>{if(!target||!fixturesCreated)return;verifyTestProject();const db=getDb();const rows=await db`select id,email from auth.users where id in (${owner},${other})`;if(rows.length!==2||rows.some(row=>row.email!==`${row.id}@synthetic.test`))throw new Error('Refusing cleanup of unexpected fixture identities');await db`delete from auth.users where id in (${owner},${other})`;await db.end();});
describe('test project identity guard',()=>{
 it('rejects nonmatching database addresses and remote or overridden Docker endpoints',()=>{
  for(const url of ['postgres://postgres:synthetic@localhost:55332/postgres','postgres://postgres:synthetic@[::1]:55332/postgres','postgres://postgres:synthetic@127.0.0.1:55322/postgres','https://postgres:synthetic@127.0.0.1:55332/postgres','postgres://postgres:synthetic@127.0.0.1:55332/postgres?host=example.test','postgres://postgres:synthetic@127.0.0.1:55332/postgres#other'])expect(()=>assertExactTarget(url)).toThrow();
  expect(()=>assertExactTarget('postgres://postgres:synthetic@127.0.0.1:55332/postgres')).not.toThrow();
  for(const host of ['tcp://example.test:2376','ssh://example.test','npipe:////remote/pipe/docker',''])expect(()=>assertLocalDocker(host,undefined)).toThrow();
  expect(()=>assertLocalDocker('npipe:////./pipe/dockerDesktopLinuxEngine',undefined)).not.toThrow();
  expect(()=>assertLocalDocker('unix:///var/run/docker.sock',undefined)).not.toThrow();
  expect(()=>assertLocalDocker('unix:///var/run/docker.sock','tcp://example.test:2376')).toThrow();
 });
 it('accepts only the running LifeHint test container and its exclusive loopback port',()=>{
  const valid:ContainerInspection={Name:'/supabase_db_lifehint-test',State:{Running:true},NetworkSettings:{Networks:{'lifehint-test':{}},Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55332'}]}}};
  expect(()=>assertTestContainer(valid)).not.toThrow();
  for(const wrong of [{...valid,Name:'/other'},{...valid,State:{Running:false}},{...valid,NetworkSettings:{...valid.NetworkSettings,Networks:{other:{}}}},{...valid,NetworkSettings:{...valid.NetworkSettings,Ports:{'5432/tcp':[{HostIp:'0.0.0.0',HostPort:'55332'}]}}},{...valid,NetworkSettings:{...valid.NetworkSettings,Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55322'}]}}},{...valid,NetworkSettings:{...valid.NetworkSettings,Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'55332'},{HostIp:'::',HostPort:'55332'}]}}}])expect(()=>assertTestContainer(wrong)).toThrow();
 });
});
describe.skipIf(!target)('isolated owner export',()=>{
 it('retains unknown nested source text and prior revisions only for their owner',async()=>{
  const db=getDb(),externalId=crypto.randomUUID();
  const original={unmapped:'Syntetisk ukjent tekst <&>',nested:{paragraph:'Syntetisk nestet\nhelsetekst'}};
  const [row]=await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'condition',${db.json({name:'Syntetisk kilde',notes:'Før',details:{original},source:{provider:'prototype',externalId}})},'prototype',${externalId}) returning id`;
  await saveHealthRecord(owner,{kind:'condition',name:'Syntetisk kilde',notes:'Etter'},row.id,1);
  const own=await exportAccount(owner),foreign=await exportAccount(other);
  const records=own.clinical_records as {id:string;data:{details:{original:unknown};notes:string}}[];
  const revisions=own.source_revisions as {record_id:string;before_record:{data:{details:{original:unknown};notes:string}};after_record:{data:{details:{original:unknown};notes:string}}}[];
  expect(records.find(item=>item.id===row.id)?.data).toMatchObject({details:{original},notes:'Etter'});
  const revision=revisions.find(item=>item.record_id===row.id);
  expect(revision?.before_record.data).toMatchObject({details:{original},notes:'Før'});
  expect(revision?.after_record.data).toMatchObject({details:{original},notes:'Etter'});
  expect((foreign.clinical_records as {id:string}[]).some(item=>item.id===row.id)).toBe(false);
  expect((foreign.source_revisions as {record_id:string}[]).some(item=>item.record_id===row.id)).toBe(false);
 });
});
