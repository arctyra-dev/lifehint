import { createHash,randomUUID } from "node:crypto";
import { mkdirSync,readFileSync,writeFileSync } from "node:fs";
import { resolve,relative,isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { z } from "zod";
import { classifyHealthRecord } from "../src/domain/health-classification";
import { clinicalRecordView,healthPlacementSchema,reclassifyHealthRecordTx } from "../src/server/health-records";
import { assertPrivateImportDatabase } from "./import-private";
import { loadLocalEnv } from "./env";

type Db=ReturnType<typeof postgres>;
const sourceRow=z.object({id:z.string().uuid(),kind:z.string(),subtype:z.string().nullable().optional(),needs_review:z.boolean().optional(),revision:z.number().int().positive(),source_provider:z.string(),external_id:z.string(),data:z.record(z.string(),z.unknown()),known_at:z.unknown()}).passthrough();
const changeSchema=z.object({id:z.string().uuid(),expectedRevision:z.number().int().positive(),before:sourceRow,proposal:healthPlacementSchema,reason:z.string(),reviewed:z.boolean(),apply:z.boolean().default(true)}).strict();
export const healthReconciliationPlanSchema=z.object({version:z.literal(1),planId:z.string().uuid(),ownerId:z.string().uuid(),createdAt:z.string(),reviewed:z.boolean(),changes:z.array(changeSchema)}).strict();
export type HealthReconciliationPlan=z.infer<typeof healthReconciliationPlanSchema>;

export function makeHealthReconciliationPlan(ownerId:string,rows:Array<Record<string,unknown>>):HealthReconciliationPlan{
  return {version:1,planId:randomUUID(),ownerId:z.string().uuid().parse(ownerId),createdAt:new Date().toISOString(),reviewed:false,changes:rows.map(raw=>{
    const row=sourceRow.parse(raw);const {reason,...proposal}=classifyHealthRecord(clinicalRecordView(row));
    return {id:row.id,expectedRevision:row.revision,before:row,proposal,reason,reviewed:false,apply:!proposal.needsReview};
  })};
}
export function validateReviewedPlan(raw:unknown,ownerId:string):HealthReconciliationPlan{
  const plan=healthReconciliationPlanSchema.parse(raw);
  if(plan.ownerId!==ownerId||!plan.reviewed||plan.changes.some(change=>(change.apply&&!change.reviewed)||change.id!==change.before.id||change.expectedRevision!==change.before.revision)||new Set(plan.changes.map(change=>change.id)).size!==plan.changes.length)throw new Error("Apply requires one expected owner and explicit review of every selected change");
  return plan;
}
const fingerprint=(value:unknown)=>createHash("sha256").update(JSON.stringify(value)).digest("hex");
export async function applyHealthReconciliation(db:Db,ownerId:string,raw:unknown){
  const plan=validateReviewedPlan(raw,ownerId);const inputHash=fingerprint(plan);
  return db.begin(async tx=>{
    const [profile]=await tx`select user_id from public.profiles where user_id=${ownerId} for update`;
    if(!profile)throw new Error("Expected owner is missing");
    const [receipt]=await tx`select operation,result from private.request_receipts where user_id=${ownerId} and request_id=${plan.planId}`;
    if(receipt){if(receipt.operation!=="health_reconcile"||receipt.result.inputHash!==inputHash)throw new Error("Plan id already belongs to different reviewed content");return {...receipt.result,replayed:true};}
    const rows=await tx`select * from public.clinical_records where user_id=${ownerId} order by id for update`;
    if(rows.length!==plan.changes.length)throw new Error("Profile membership changed; generate a new dry-run");
    // Validate the entire atomic group before making the first mutation.
    for(const change of plan.changes){
      const row=rows.find(row=>row.id===change.id);
      if(!row||row.revision!==change.expectedRevision||row.source_provider!==change.before.source_provider||row.external_id!==change.before.external_id||fingerprint(row.data)!==fingerprint(change.before.data))throw new Error("Profile owner, source or revision changed; generate a new dry-run");
    }
    const moves=[];
    for(const change of plan.changes){
      if(!change.apply)continue;
      const before=rows.find(row=>row.id===change.id)!;
      if(before.kind===change.proposal.kind&&(before.subtype??null)===(change.proposal.subtype??null)&&before.needs_review===change.proposal.needsReview)continue;
      const saved=await reclassifyHealthRecordTx(tx,ownerId,change.id,change.expectedRevision,change.proposal);
      moves.push({id:change.id,beforeRevision:change.expectedRevision,afterRevision:saved.revision,before:{kind:before.kind,subtype:before.subtype,needsReview:before.needs_review},after:{...change.proposal,needsReview:saved.needsReview}});
    }
    const result={planId:plan.planId,inputHash,count:rows.length,skipped:plan.changes.filter(change=>!change.apply).length,moves,replayed:false};
    await tx`insert into private.request_receipts(user_id,request_id,operation,result) values(${ownerId},${plan.planId},'health_reconcile',${tx.json(JSON.parse(JSON.stringify(result)))})`;
    return result;
  });
}
function privatePath(root:string,path:string){const base=resolve(root,".local/journal-health-refinement");const result=resolve(root,path);const within=relative(base,result);if(within.startsWith("..")||isAbsolute(within)||within==="")throw new Error("Reports and reviewed plans must remain under .local/journal-health-refinement");return result;}
/** No data is read until the CLI is explicitly run. Dry-run never modifies clinical records. */
export async function runHealthReconciliation(args=process.argv.slice(2)){
  const options=new Map<string,string>();let apply=false;
  for(let index=0;index<args.length;index++){const arg=args[index];if(arg==="--apply"){apply=true;continue;}if(arg==="--dry-run")continue;if(!["--owner","--plan","--report"].includes(arg)||!args[index+1]||args[index+1].startsWith("--"))throw new Error("Use --owner UUID [--dry-run --report PRIVATE_PATH | --apply --plan PRIVATE_PATH]");options.set(arg,args[++index]);}
  const ownerId=z.string().uuid().parse(options.get("--owner"));const root=resolve(fileURLToPath(new URL("..",import.meta.url)));loadLocalEnv(root);
  if(!/^project_id\s*=\s*"lifehint-local"/m.test(readFileSync(resolve(root,"supabase/config.toml"),"utf8")))throw new Error("Unexpected LifeHint project");
  const url=process.env.DATABASE_URL;if(!url)throw new Error("Missing local database configuration");assertPrivateImportDatabase(url);
  const email=process.env.LIFEHINT_OWNER_EMAIL;if(!email)throw new Error("Missing trusted owner configuration");
  const db=postgres(url,{prepare:false,max:1});
  try{
    const [trusted]=await db`select p.user_id from public.profiles p join auth.users u on u.id=p.user_id where p.user_id=${ownerId} and not p.is_demo and lower(u.email)=${email.toLowerCase().trim()}`;
    if(!trusted)throw new Error("Expected owner does not match trusted LifeHint owner configuration");
    mkdirSync(resolve(root,".local/journal-health-refinement"),{recursive:true,mode:0o700});
    if(apply){
      if(!options.has("--plan"))throw new Error("Apply requires an explicitly reviewed private plan");
      const plan=JSON.parse(readFileSync(privatePath(root,options.get("--plan")!),"utf8"));const result=await applyHealthReconciliation(db,ownerId,plan);
      writeFileSync(privatePath(root,options.get("--report")??".local/journal-health-refinement/health-applied.json"),JSON.stringify(result,null,2),{mode:0o600});
      console.log("Reviewed health reconciliation applied; private receipt saved.");return result;
    }
    const rows=await db`select * from public.clinical_records where user_id=${ownerId} order by id`;
    const plan=makeHealthReconciliationPlan(ownerId,rows);const reportPath=privatePath(root,options.get("--report")??".local/journal-health-refinement/health-proposed.json");
    writeFileSync(reportPath,JSON.stringify(plan,null,2),{mode:0o600});
    const lines=plan.changes.map(change=>`- ${change.before.data.name??"Uten navn"}: ${change.before.kind}${change.before.subtype?" / "+change.before.subtype:""} → ${change.proposal.kind}${change.proposal.subtype?" / "+change.proposal.subtype:""}${change.apply?" (foreslått valgt; krever kontroll)":" (hoppes over; beholdes uendret)"}. ${change.reason}`);
    writeFileSync(privatePath(root,".local/journal-health-refinement/health-proposed.md"),["# Privat forslag til gjennomgang","","Ingen oppføringer er flyttet. Kontroller hver valgt oppføring før reviewed settes til true. Sett apply=false for oppføringer som skal beholdes helt uendret; disse trenger ikke per-rad-godkjenning. Hele profilens revisjoner og medlemskap kontrolleres likevel. Originaldata, felter og kilde finnes i JSON-planen.","",...lines].join("\n"),{mode:0o600});
    console.log("Dry-run saved a private proposal. No health records were changed.");return plan;
  }finally{await db.end();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))runHealthReconciliation().catch(()=>{console.error("Health reconciliation stopped. Inspect the private plan and expected owner/revisions; no health values were printed.");process.exitCode=1;});
