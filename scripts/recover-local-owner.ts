import { readFileSync } from "node:fs";
import { dirname,resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { loadLocalEnv } from "./env";

/** Only the local LifeHint owner can be recovered; never accept arbitrary user IDs. */
export function assertRecoveryTarget(databaseUrl:string,projectId:string,ownerEmail:string|undefined,confirmation:string|undefined){
  let url:URL;
  try{url=new URL(databaseUrl);}catch{throw new Error("Recovery requires the local LifeHint database.");}
  if(!["postgres:","postgresql:"].includes(url.protocol)||!["localhost","127.0.0.1","[::1]"].includes(url.hostname)||url.port!=="55322"||url.pathname!=="/postgres"||projectId!=="lifehint-local")throw new Error("Recovery only permits LifeHint local project on loopback port 55322.");
  const owner=ownerEmail?.trim().toLowerCase();
  if(!owner||!confirmation||confirmation.trim().toLowerCase()!==owner)throw new Error("Set LIFEHINT_OWNER_EMAIL and pass the identical email using --confirm-owner=<email>.");
  return owner;
}

export async function recoverLocalOwner(){
  const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
  loadLocalEnv(root);
  const args=process.argv.slice(2);
  if(args.length!==1||!args[0].startsWith("--confirm-owner="))throw new Error("Usage: pnpm exec tsx scripts/recover-local-owner.ts --confirm-owner=<configured-owner-email>");
  const project=/^project_id\s*=\s*"([^"]+)"/m.exec(readFileSync(resolve(root,"supabase/config.toml"),"utf8"))?.[1]??"";
  const databaseUrl=process.env.DATABASE_URL??"";
  const owner=assertRecoveryTarget(databaseUrl,project,process.env.LIFEHINT_OWNER_EMAIL,args[0].slice("--confirm-owner=".length));
  const sql=postgres(databaseUrl,{max:1,prepare:false,connect_timeout:5});
  try{
    await sql.begin(async tx=>{
      const [schema]=await tx`select to_regclass('public.profiles') is not null and to_regclass('private.jobs') is not null and to_regclass('pgmq.q_lifehint_jobs') is not null as valid`;
      if(!schema.valid)throw new Error("Recovery requires the LifeHint schema.");
      const [migration]=await tx`select version from supabase_migrations.schema_migrations where version='20261023132359'`;
      if(!migration)throw new Error("Recovery requires the expected LifeHint migration history.");
      const users=await tx`select u.id from auth.users u join public.profiles p on p.user_id=u.id where lower(u.email)=${owner} for update of p`;
      if(users.length!==1)throw new Error("The configured LifeHint owner profile was not found uniquely.");
      const id=users[0].id;
      await tx`update public.profiles set account_generation=account_generation+1,updated_at=now() where user_id=${id}`;
      const jobs=await tx`update private.jobs set status=case when status='succeeded' then status else 'cancelled' end,payload='{}',lease_token=null,lease_until=null,updated_at=now() where user_id=${id} returning message_id`;
      for(const job of jobs)if(job.message_id)await tx`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
      await tx`delete from auth.mfa_factors where user_id=${id} and status='verified'`;
      await tx`delete from auth.refresh_tokens where user_id::text=${String(id)}`;
      await tx`delete from auth.sessions where user_id=${id}`;
    });
  }finally{await sql.end();}
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  recoverLocalOwner().then(()=>console.log("LifeHint local owner recovery completed. Verified MFA factors, sessions and pending work were revoked. Sign in again with a fresh email code.")).catch(error=>{
    const message=error instanceof Error&&(/^(Recovery|Set LIFEHINT|Usage:|The configured LifeHint)/.test(error.message))?error.message:"Local owner recovery failed. Check the isolated LifeHint database and configuration.";
    console.error(message);process.exitCode=1;
  });
}
