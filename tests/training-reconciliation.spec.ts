import {test,expect} from '@playwright/test';
import {createClient} from '@supabase/supabase-js';
import {readFileSync} from 'node:fs';
import postgres from 'postgres';
import {assertTestDatabase} from '../scripts/local';
import {makeLegacyWorkoutPlan,type LegacyClinicalSource} from '../src/domain/legacy-workouts';
import {reconciliationDataHash} from '../src/lib/reconciliation-hash';

// Real local Auth/API/DB projection with independent synthetic source content.
test.use({serviceWorkers:'block',trace:'off'});
const target=JSON.parse(readFileSync('.local/test-env.json','utf8')) as {databaseUrl:string;apiUrl:string;serviceKey:string};assertTestDatabase(target.databaseUrl);if(new URL(target.apiUrl).port!=='55331')throw new Error('Unexpected test Auth');
const db=postgres(target.databaseUrl,{max:1,prepare:false}),admin=createClient(target.apiUrl,target.serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const email=`training-review-${crypto.randomUUID()}@synthetic.test`;let owner='';
test.beforeAll(async()=>{const created=await admin.auth.admin.createUser({email,email_confirm:true});if(created.error||!created.data.user)throw new Error('Synthetic owner setup failed');owner=created.data.user.id;await db`insert into public.profiles(user_id,is_demo) values(${owner},true)`;});
test.afterAll(async()=>{if(owner){const deleted=await admin.auth.admin.deleteUser(owner);expect(deleted.error).toBeNull();}await db.end();});
test('proven training moves out of review, uncertain sources stay, archived targets retain proof and invalid receipts restore review',async({page})=>{
  const remote=Array.from({length:4},(_,index)=>({id:91001+index,week:9,session:index<2?7:8,session_order:index<2?(index+1)*2:2,session_focus:'Uavhengig syntetisk fokus',body_part:null,exercise_name:`Syntetisk kildeøvelse ${index+1}`,set_count:2,rep_min:null,rep_max:null,duration_low_min:null,duration_high_min:null,length_meter:null,warm_up:false,drop:false,note:'Uavhengig syntetisk instruksjon'}));
  for(const original of remote){const externalId=`synthetic-ui:4_week_program:${original.id}`;await db`insert into public.clinical_records(user_id,kind,data,source_provider,external_id) values(${owner},'archive',${db.json({name:original.exercise_name,notes:original.note,date:null,source:{provider:'prototype',externalId},details:{collection:'4_week_program',original}})},'prototype',${externalId})`;}
  const sources=await db`select * from public.clinical_records where user_id=${owner} order by id`;
  const {plan,skipped}=makeLegacyWorkoutPlan(owner,sources as unknown as LegacyClinicalSource[],remote);expect(plan.templates).toHaveLength(1);expect(skipped).toHaveLength(1);plan.reviewed=true;
  const template=plan.templates[0];await db`insert into public.workout_templates(id,user_id,name,exercises) values(${template.templateId},${owner},${template.content.name},${db.json(template.content.exercises)})`;
  const result={version:1,inputHash:reconciliationDataHash(plan),remoteHash:plan.remoteHash,mappings:template.sources.map((source,exerciseIndex)=>({kind:'workout-exercise',recordId:source.recordId,sourceRevision:source.expectedRevision,sourceProvider:source.sourceProvider,sourceExternalId:source.sourceExternalId,sourceDataHash:source.sourceDataHash,templateId:template.templateId,contentHash:template.contentHash,exerciseIndex}))};
  await db`insert into private.request_receipts(user_id,request_id,operation,result) values(${owner},${plan.planId},'workout_reconcile_v1',${db.json(result)})`;
  const link=await admin.auth.admin.generateLink({type:'magiclink',email});if(link.error)throw new Error('Synthetic OTP setup failed');const login=await page.request.post('/api/auth/verify',{data:{email,token:link.data.properties.email_otp},headers:{Origin:'http://localhost:3018'}});expect(login.status()).toBe(200);
  await page.goto('/health?section=review');const review=page.getByRole('region',{name:'Opplysninger til gjennomgang',exact:true});
  await expect(review).toHaveCount(0);
  await page.getByRole('link',{name:'Trening',exact:true}).filter({visible:true}).first().click();const card=page.getByRole('article',{name:template.content.name,exact:true});await expect(card).toContainText('0 gjennomføringer');await card.getByRole('link',{name:template.content.name,exact:true}).click();const detail=page.locator('main#main');await expect(detail).toContainText('Syntetisk kildeøvelse 1');await expect(detail).toContainText('Syntetisk kildeøvelse 2');await expect(detail).toContainText('Uavhengig syntetisk instruksjon');
  const archived=await page.request.patch(`/api/workout-templates/${template.templateId}`,{data:{archived:true,expectedRevision:1,requestId:crypto.randomUUID()},headers:{Origin:'http://localhost:3018'}});expect(archived.status()).toBe(200);
  await page.goto('/health?section=review');await expect(review.getByText('Syntetisk kildeøvelse 1',{exact:true})).toHaveCount(0);
  await db`update private.request_receipts set result='{"version":99,"mappings":[]}' where user_id=${owner} and request_id=${plan.planId}`;
  await page.reload();await expect(review).toHaveCount(0);
  expect(await db`select * from public.clinical_records where user_id=${owner} order by id`).toEqual(sources);expect(await db`select id from public.activity_workout_links where user_id=${owner}`).toHaveLength(0);
});
