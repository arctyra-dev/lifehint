import { describe, expect, it } from "vitest";
import { mergeJournalSuggestion, type JournalFields } from "../src/domain/journal-draft";
import type { CaptureItem } from "../src/contracts";
const empty: JournalFields = {energy:null,quality:null,note:"",factors:[],symptoms:[],placeId:null};
const item = (value: Partial<CaptureItem> = {}): CaptureItem => ({id:crypto.randomUUID(),type:"factor",date:"2026-10-20",kind:"night",label:"Toalettbesøk",value:{code:"night_toilet",label:"Toalettbesøk",value:true},status:"draft",clarification:null,...value});
describe("journal suggestions preserve the manual draft",()=>{
  it("adds a new factor without touching the short note",()=>{
    const current={...empty,note:"Syntetisk engangshendelse"};
    const result=mergeJournalSuggestion(current,empty,item());
    expect(result.conflict).toBe(false);expect(result.draft.note).toBe(current.note);expect(result.draft.factors).toHaveLength(1);
  });
  it("requires review rather than replacing a factor changed after submission",()=>{
    const current={...empty,factors:[{code:"night_toilet",label:"Toalettbesøk",value:false}]};
    expect(mergeJournalSuggestion(current,empty,item()).conflict).toBe(true);
    expect(current.factors[0].value).toBe(false);
  });
  it("does not overwrite a manually entered short note",()=>{
    const current={...empty,note:"Min egen tekst"};
    const result=mergeJournalSuggestion(current,empty,item({type:"note",value:"Et annet notat"}));
    expect(result.conflict).toBe(true);expect(result.draft.note).toBe(current.note);
  });
  it("requires review when a factor or symptom was removed after submission",()=>{
    const submitted={...empty,factors:[{code:"night_toilet",label:"Toalettbesøk",value:true}],symptoms:[{code:"synthetic",label:"Syntetisk symptom",severity:2}]};
    expect(mergeJournalSuggestion(empty,submitted,item()).conflict).toBe(true);
    expect(mergeJournalSuggestion(empty,submitted,item({type:"symptom",value:submitted.symptoms[0]})).conflict).toBe(true);
  });
  it("uses the sleep rating for a night assessment and protects manual edits",()=>{
    const suggestion=item({type:"energy",value:3});
    expect(mergeJournalSuggestion(empty,empty,suggestion).draft.quality).toBe(3);
    expect(mergeJournalSuggestion({...empty,quality:4},empty,suggestion).conflict).toBe(true);
  });
  it("keeps medical and other-period suggestions for separate review",()=>{
    expect(mergeJournalSuggestion(empty,empty,item({type:"medical"})).conflict).toBe(true);
  });
});
