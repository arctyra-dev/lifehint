import { describe,expect,it,vi } from "vitest";
vi.mock("server-only",()=>({}));
import { makeHealthReconciliationPlan,validateReviewedPlan } from "../scripts/reconcile-health-profile";

const owner="11111111-1111-4111-8111-111111111111";
const row={id:"22222222-2222-4222-8222-222222222222",kind:"archive",data:{name:"Syntetisk allergiprøve",notes:"",details:{original:{synthetic:true}},source:{provider:"demo",externalId:"synthetic"}},source_provider:"demo",external_id:"synthetic",known_at:"2026-01-01T00:00:00Z",revision:1,subtype:null,needs_review:false};
describe("private reconciliation plans",()=>{
  it("defaults every proposal to unreviewed and preserves exact source contents",()=>{
    const plan=makeHealthReconciliationPlan(owner,[row]);
    expect(plan.reviewed).toBe(false);expect(plan.changes[0]).toMatchObject({reviewed:false,expectedRevision:1,before:{data:row.data},proposal:{kind:"lab"}});
    expect(()=>validateReviewedPlan(plan,owner)).toThrow();
  });
  it("requires explicit overall and per-row review and exact expected owner",()=>{
    const plan=makeHealthReconciliationPlan(owner,[row]);plan.reviewed=true;
    expect(()=>validateReviewedPlan(plan,owner)).toThrow();
    plan.changes[0].reviewed=true;expect(()=>validateReviewedPlan(plan,owner)).not.toThrow();
    expect(()=>validateReviewedPlan(plan,"33333333-3333-4333-8333-333333333333")).toThrow();
  });
  it("leaves ambiguous proposals unapplied and permits an unreviewed skipped row",()=>{
    const plan=makeHealthReconciliationPlan(owner,[{...row,data:{...row.data,name:"Syntetisk ukjent helsedetalj"}}]);
    expect(plan.changes[0]).toMatchObject({apply:false,reviewed:false,proposal:{needsReview:true}});
    plan.reviewed=true;expect(()=>validateReviewedPlan(plan,owner)).not.toThrow();
    Object.assign(plan.changes[0],{apply:true});expect(()=>validateReviewedPlan(plan,owner)).toThrow();
  });
});
