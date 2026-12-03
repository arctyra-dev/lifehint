import { describe,it,expect,afterAll } from "vitest";
import postgres from "postgres";

// Never fall back to DATABASE_URL. These tests may only connect to the isolated LifeHint test port.
const databaseUrl=process.env.LIFEHINT_TEST_DATABASE_URL;
if(databaseUrl){const url=new URL(databaseUrl);if(!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55332"||url.pathname!=="/postgres")throw new Error("Refusing non-LifeHint test database");}
const sql=databaseUrl?postgres(databaseUrl,{max:1,prepare:false}):null;
afterAll(async()=>{await sql?.end();});
describe.skipIf(!sql)("LifeHint database ownership",()=>{
  it("protects cross-owner places and revisions and does not expose privileged writes",async()=>{
    await sql!.begin(async tx=>{
      const userA=crypto.randomUUID(),userB=crypto.randomUUID();
      await tx`insert into auth.users(id,aud,role,email) values(${userA},'authenticated','authenticated',${userA+'@synthetic.test'}),(${userB},'authenticated','authenticated',${userB+'@synthetic.test'})`;
      await tx`insert into public.profiles(user_id,is_demo) values(${userA},true),(${userB},true)`;
      const [place]=await tx`insert into public.places(user_id,name,time_zone) values(${userA},'Syntetisk sted','Europe/Oslo') returning id`;
      const [ownPlace]=await tx`insert into public.places(user_id,name,time_zone) values(${userB},'Syntetisk sted B','Europe/Oslo') returning id`;
      const sessionB=crypto.randomUUID();
      await tx`insert into auth.sessions(id,user_id) values(${sessionB},${userB})`;
      await expect(tx.savepoint(async scope=>{await scope`insert into public.daily_entries(user_id,date,kind,place_id) values(${userB},'2026-10-01','day',${place.id})`;})).rejects.toMatchObject({code:"23503"});
      await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:userB,role:"authenticated",aal:"aal1",session_id:sessionB})},true)`;
      await tx`set local role authenticated`;
      expect(await tx`select * from public.places where id=${place.id}`).toHaveLength(0);
      expect(await tx`select * from public.places where id=${ownPlace.id}`).toHaveLength(1);
      await expect(tx.savepoint(async scope=>{await scope`update public.profiles set is_demo=false where user_id=${userB}`;})).rejects.toMatchObject({code:"42501"});
      await expect(tx.savepoint(async scope=>{await scope`select * from private.jobs`;})).rejects.toMatchObject({code:"42501"});
      await tx`reset role`;
      await tx`insert into auth.mfa_factors(id,user_id,friendly_name,factor_type,status,secret,created_at,updated_at) values(${crypto.randomUUID()},${userB},'Syntetisk testfaktor','totp','verified','synthetic-test-only',now(),now())`;
      await tx`set local role authenticated`;
      expect(await tx`select * from public.places where id=${ownPlace.id}`).toHaveLength(0);
      await tx`select set_config('request.jwt.claims',${JSON.stringify({sub:userB,role:"authenticated",aal:"aal2",session_id:sessionB})},true)`;
      expect(await tx`select * from public.places where id=${ownPlace.id}`).toHaveLength(1);
      await tx`reset role`;
      await tx`delete from auth.sessions where id=${sessionB}`;
      await tx`set local role authenticated`;
      expect(await tx`select * from public.places where id=${ownPlace.id}`).toHaveLength(0);
      await tx`reset role`;
      await tx`delete from auth.users where id in (${userA},${userB})`;
    });
  });
});
