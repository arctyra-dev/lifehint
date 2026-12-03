import { readFileSync,writeFileSync,mkdirSync } from 'node:fs';
import { resolve,relative,isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLocalEnv } from './env';
import { assertPrivateImportDatabase } from './import-private';
import { getDb } from '../src/server/db';
import { makeLegacyWorkoutPlan,type LegacyClinicalSource } from '../src/domain/legacy-workouts';
import { applyReviewedTrainingReconciliation } from '../src/server/workout-reconciliation';

export function privateTrainingPath(root:string,value:string){
  const path=resolve(root,value),within=relative(resolve(root,'.local'),path);
  if(!within||within.startsWith('..')||isAbsolute(within))throw new Error('Training reconciliation artifacts must stay in ignored .local');
  return path;
}
export async function runTrainingReconciliation(args=process.argv.slice(2)){
  const root=resolve(fileURLToPath(new URL('..',import.meta.url)));loadLocalEnv(root);
  assertPrivateImportDatabase(process.env.DATABASE_URL!);
  const options=new Map<string,string>();for(let i=0;i<args.length;i++){if(args[i]==='--apply')continue;if(!['--remote','--plan','--report'].includes(args[i])||!args[i+1])throw new Error('Use --remote private-snapshot [--plan private-plan] [--report private-report] [--apply]');options.set(args[i],args[++i]);}
  if(!options.has('--remote'))throw new Error('An explicit CLI-read private remote snapshot is required');
  const snapshot=JSON.parse(readFileSync(privateTrainingPath(root,options.get('--remote')!),'utf8'));
  if(!Array.isArray(snapshot.rows))throw new Error('Expected CLI JSON rows');
  const planPath=privateTrainingPath(root,options.get('--plan')??'.local/training-reconciliation/plan.json');
  const reportPath=privateTrainingPath(root,options.get('--report')??'.local/training-reconciliation/report.json');
  mkdirSync(resolve(root,'.local/training-reconciliation'),{recursive:true,mode:0o700});
  const db=getDb();
  try{
    const email=process.env.LIFEHINT_OWNER_EMAIL?.toLowerCase().trim();if(!email)throw new Error('Trusted owner configuration missing');
    const owners=await db`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id where not p.is_demo and lower(u.email)=${email}`;
    if(owners.length!==1)throw new Error('Expected one configured private LifeHint owner');const ownerId=owners[0].user_id as string;
    if(args.includes('--apply')){
      const plan=JSON.parse(readFileSync(planPath,'utf8'));
      const result=await applyReviewedTrainingReconciliation(ownerId,plan,snapshot.rows);
      writeFileSync(reportPath,JSON.stringify({appliedAt:new Date().toISOString(),...result},null,2),{mode:0o600});
      console.log(JSON.stringify({applied:true,replayed:result.replayed,templates:new Set(result.mappings.map(m=>m.templateId)).size,sourceRows:result.mappings.length}));
      return result;
    }
    const rows=await db`select * from public.clinical_records where user_id=${ownerId} and source_provider='prototype' and data->'details'->>'collection'='4_week_program' order by id`;
    const proposed=makeLegacyWorkoutPlan(ownerId,rows as unknown as LegacyClinicalSource[],snapshot.rows);
    writeFileSync(planPath,JSON.stringify(proposed.plan,null,2),{mode:0o600});
    writeFileSync(reportPath,JSON.stringify({mode:'dry-run',createdAt:new Date().toISOString(),...proposed},null,2),{mode:0o600});
    console.log(JSON.stringify({applied:false,templates:proposed.plan.templates.length,selectedRows:proposed.plan.templates.reduce((n,t)=>n+t.sources.length,0),retainedRows:proposed.skipped.reduce((n,g)=>n+g.rows,0),retainedGroups:proposed.skipped.length}));
    return proposed;
  }finally{await db.end();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))runTrainingReconciliation().catch(()=>{console.error('Training reconciliation stopped. Inspect the private plan and source/revision checks; no private values were printed.');process.exitCode=1;});
