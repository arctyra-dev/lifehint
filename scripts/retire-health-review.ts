import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {getDb} from '../src/server/db';
import {planReviewRetirement,retireHealthReviewTx,type ReviewRetirementPlan} from '../src/server/health-review-retirement';

// Explicit one-owner maintenance. The caller must first review a private dry-run plan.
const target=new URL(process.env.DATABASE_URL??'');
if(target.hostname!=='127.0.0.1'||target.port!=='55322'||target.pathname!=='/postgres')throw Error('Requires LifeHint development database55322');
const config=readFileSync('supabase/config.toml','utf8');if(!/^project_id = "lifehint-local"/m.test(config))throw Error('Wrong project');
const publication=execFileSync('docker',['ps','--filter','name=^supabase_db_lifehint-local$','--format','{{.Names}} {{.Ports}}'],{encoding:'utf8',windowsHide:true});if(!publication.includes('supabase_db_lifehint-local 127.0.0.1:55322->5432/tcp'))throw Error('Wrong DB publication');
const email=process.env.LIFEHINT_OWNER_EMAIL?.trim().toLowerCase();if(!email)throw Error('Trusted owner configuration missing');
const mode=process.argv[2];if(!['--dry-run','--apply'].includes(mode))throw Error('Choose --dry-run or --apply');
const path='.local/health-profile-context/review-retirement-plan.json',db=getDb();
try{
 const users=await db`select p.user_id from public.profiles p join auth.users a on a.id=p.user_id where not p.is_demo and lower(a.email)=${email}`;if(users.length!==1)throw Error('Expected one trusted private owner');
 if(mode==='--dry-run'){const plan=await planReviewRetirement(String(users[0].user_id));mkdirSync('.local/health-profile-context',{recursive:true});writeFileSync(path,JSON.stringify(plan,null,2));const references=await db`select count(*)::int as count from public.symptom_definitions where user_id=${plan.userId} and source_clinical_record_id=any(${plan.records.map(row=>row.id)}::uuid[])`;console.log(JSON.stringify({candidateCount:plan.records.length,normalizedSourcePointers:references[0].count,privatePlanWritten:true}));}
 else{const plan=JSON.parse(readFileSync(path,'utf8')) as ReviewRetirementPlan;if(plan.userId!==users[0].user_id)throw Error('Plan owner mismatch');const fresh=await planReviewRetirement(plan.userId);if(JSON.stringify(fresh)!==JSON.stringify(plan))throw Error('Retirement eligibility changed; review a fresh plan');const result=await db.begin(tx=>retireHealthReviewTx(tx,plan));writeFileSync('.local/health-profile-context/review-retirement-result.json',JSON.stringify(result));console.log(JSON.stringify({retired:result,remainingCandidates:(await planReviewRetirement(plan.userId)).records.length}));}
}finally{await db.end();}
