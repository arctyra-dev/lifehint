import {afterAll,beforeAll,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {getDb} from '../src/server/db';
import {getDay} from '../src/server/repository';
const url=process.env.LIFEHINT_TEST_DATABASE_URL;
if(url){const parsed=new URL(url);if(parsed.hostname!=='127.0.0.1'||parsed.port!=='55332'||parsed.pathname!=='/postgres')throw new Error('LIFEHINT_TEST_ONLY');}
const owner=crypto.randomUUID();
beforeAll(async()=>{if(!url)return;process.env.DATABASE_URL=url;const db=getDb();await db`insert into auth.users(id,aud,role,email) values(${owner},'authenticated','authenticated',${owner+'@synthetic.test'})`;await db`insert into public.profiles(user_id,time_zone) values(${owner},'Pacific/Kiritimati')`;});
afterAll(async()=>{if(!url)return;const db=getDb();await db`delete from auth.users where id=${owner}`;await db.end();});
describe.skipIf(!url)('lunar context in ordinary day reads',()=>{
 it('returns lunar context for the requested historical day without weather or a journal entry',async()=>{
  const day=await getDay(owner,'2024-04-08','day');
  expect(day.weather).toBeNull();
  expect(day.moon).toMatchObject({referenceAt:'2024-04-07T22:00:00.000Z',timeZone:'Pacific/Kiritimati'});
 });
 it('uses the immutable explicit place zone even without weather observations',async()=>{
  const db=getDb();
  const[p]=await db`insert into public.places(user_id,name,time_zone) values(${owner},'Synthetic travel','America/Los_Angeles') returning id`;
  const[v]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${p.id},1,'{"name":"Synthetic travel","timeZone":"America/Los_Angeles"}') returning id`;
  await db`insert into public.daily_entries(user_id,date,kind,place_id,place_version_id) values(${owner},'2024-04-09','day',${p.id},${v.id})`;
  await db`update public.places set time_zone='Asia/Tokyo' where user_id=${owner} and id=${p.id}`;
  expect((await getDay(owner,'2024-04-09','day')).moon).toMatchObject({referenceAt:'2024-04-09T19:00:00.000Z',timeZone:'America/Los_Angeles'});
 });
 it('uses a fully confirmed stay zone when a day has no weather observations',async()=>{
  const db=getDb();
  const[p]=await db`insert into public.places(user_id,name,time_zone) values(${owner},'Synthetic stay','Europe/Oslo') returning id`;
  const[v]=await db`insert into public.place_versions(user_id,place_id,version,data) values(${owner},${p.id},1,'{"name":"Synthetic stay","timeZone":"Europe/Oslo"}') returning id`;
  await db`insert into public.stays(user_id,place_id,place_version_id,start_at,end_at,kind,confirmed) values(${owner},${p.id},${v.id},'2024-04-09T22:00:00Z','2024-04-10T22:00:00Z','day',true)`;
  expect((await getDay(owner,'2024-04-10','day')).moon).toMatchObject({referenceAt:'2024-04-10T10:00:00.000Z',timeZone:'Europe/Oslo'});
 });
});
