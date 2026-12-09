import { describe, expect, it } from "vitest";
import { healthRecordInputSchema,healthPreferenceMetadataPatchSchema, mergeHealthRecordData } from "../src/domain/health-records";
import { classifyHealthRecord } from "../src/domain/health-classification";

// Independent synthetic examples; no private source content.
describe("typed health records", () => {
  it("validates typed condition facts and real ordered start/end dates", () => {
    expect(healthRecordInputSchema.safeParse({kind:"condition",name:"Syntetisk tilstand",severity:"Moderat",frequency:"Ved anstrengelse",startedOn:"2026-01-02",stoppedOn:null}).success).toBe(true);
    for(const dates of [{startedOn:"2026-02-30"},{stoppedOn:"2026-13-01"},{startedOn:"2026-04-02",stoppedOn:"2026-04-01"}])expect(healthRecordInputSchema.safeParse({kind:"condition",name:"Syntetisk",...dates}).success).toBe(false);
    expect(healthRecordInputSchema.safeParse({kind:"regimen",subtype:"medication",name:"Syntetisk",severity:"alvorlig"}).success).toBe(false);
  });
  it("preserves omitted typed facts and uses explicit null to clear without restoring originals", () => {
    const old={details:{severity:"Lett",startedOn:"2026-01-02",stoppedOn:"2026-03-01",frequency:"Ukentlig",original:{severity:"unclear legacy",started_on:"old"}}};
    const omitted=mergeHealthRecordData(old,healthRecordInputSchema.parse({kind:"condition",name:"Syntetisk"}));
    expect(omitted.details).toEqual(old.details);
    const cleared=mergeHealthRecordData(old,healthRecordInputSchema.parse({kind:"condition",name:"Syntetisk",severity:null,startedOn:null,frequency:null}));
    expect(cleared.details).toEqual({...old.details,severity:null,startedOn:null,frequency:null});
  });
  it("checks a partial date correction against the retained opposite date and leaves empty legacy data untouched",()=>{
    expect(()=>mergeHealthRecordData({details:{startedOn:"2026-03-01"}},healthRecordInputSchema.parse({kind:"condition",name:"Syntetisk",stoppedOn:"2026-02-01"}))).toThrow();
    expect(mergeHealthRecordData({name:"Syntetisk",notes:""},healthRecordInputSchema.parse({kind:"condition",name:"Syntetisk"}))).toEqual({name:"Syntetisk",notes:""});
  });
  it("preserves omitted malformed dates while allowing unrelated edits and explicit independent date corrections",()=>{
    const original={started_on:"synthetic unknown",stopped_on:"synthetic unknown"};
    for(const category of [{kind:"condition"},{kind:"regimen",subtype:"medication"}]){
      const old={details:{startedOn:"2026-02-30",stoppedOn:"not a confirmed date",original}};
      const input={...category,name:"Syntetisk",notes:"Changed synthetic note"};
      expect(mergeHealthRecordData(old,healthRecordInputSchema.parse(input))).toMatchObject({notes:input.notes,details:old.details});
      const corrected=mergeHealthRecordData(old,healthRecordInputSchema.parse({...input,stoppedOn:"2026-04-01"}));
      expect(corrected.details).toEqual({...old.details,stoppedOn:"2026-04-01"});
      const cleared=mergeHealthRecordData(old,healthRecordInputSchema.parse({...input,startedOn:null}));
      expect(cleared.details).toEqual({...old.details,startedOn:null});
      expect(healthRecordInputSchema.safeParse({...input,startedOn:"2026-02-30"}).success).toBe(false);
    }
  });
  it("accepts explicit goal categories and independent preference attitude and priority",()=>{
    const goal=healthRecordInputSchema.parse({kind:"goal",name:"Syntetisk mål",goalCategory:"nutrition"});
    expect(mergeHealthRecordData({details:{original:{synthetic:true}}},goal)).toMatchObject({details:{goalCategory:"nutrition",original:{synthetic:true}}});
    const preference=healthRecordInputSchema.parse({kind:"preference",subtype:"food",name:"Syntetisk matvalg",preferenceStance:"avoid",preferencePriority:"high"});
    expect(mergeHealthRecordData({details:{priority:7,original:{preference:"legacy"}}},preference)).toMatchObject({details:{preferenceStance:"avoid",preferencePriority:"high",priority:7,original:{preference:"legacy"}}});
    expect(healthRecordInputSchema.safeParse({kind:"goal",name:"Syntetisk",goalCategory:"inferred"}).success).toBe(false);
    expect(healthRecordInputSchema.safeParse({kind:"condition",name:"Syntetisk",preferenceStance:"prefer"}).success).toBe(false);
  });
  it("restricts badge updates to explicit preference metadata and a required revision",()=>{
    const patch={operation:"preference-metadata",expectedRevision:2,preferencePriority:"normal"};
    expect(healthPreferenceMetadataPatchSchema.parse(patch)).toEqual(patch);
    for(const invalid of [{...patch,notes:"Must not overwrite"},{...patch,userId:"other"},{...patch,expectedRevision:undefined},{operation:"preference-metadata",expectedRevision:2},{...patch,preferencePriority:"urgent"}])expect(healthPreferenceMetadataPatchSchema.safeParse(invalid).success).toBe(false);
  });
  it("never derives goal or preference metadata from legacy names and notes; omission preserves and null clears",()=>{
    const legacy={name:"Syntetisk vektmål",notes:"Syntetisk foretrekker noe",details:{original:{priority:"high",preference:"avoid"}}};
    const unchanged=mergeHealthRecordData(legacy,healthRecordInputSchema.parse({kind:"goal",name:legacy.name,notes:legacy.notes}));
    expect(unchanged.details).toEqual(legacy.details);
    const cleared=mergeHealthRecordData({details:{goalCategory:"training",original:{synthetic:true}}},healthRecordInputSchema.parse({kind:"goal",name:"Syntetisk",goalCategory:null}));
    expect(cleared).toMatchObject({details:{goalCategory:null,original:{synthetic:true}}});
  });
  it("preserves unknown lab dates, units, text and comparison operators", () => {
    expect(healthRecordInputSchema.parse({kind:"lab",name:"Syntetisk prøve",value:"ukjent",unit:null,date:null,operator:"<"})).toMatchObject({value:"ukjent",unit:null,date:null,operator:"<"});
    expect(healthRecordInputSchema.safeParse({kind:"lab",name:"Prøve",date:"2026-02-31"}).success).toBe(false);
  });
  it("stores a lab reference separately and preserves it when older clients omit it", () => {
    const previous = { value: 0.12, operator: null, unit: "syntetisk enhet", referenceRange: "< 0,40 syntetisk enhet" };
    const input = { kind: "lab", name: "Syntetisk prøve" };
    expect(mergeHealthRecordData(previous, healthRecordInputSchema.parse(input))).toMatchObject(previous);
    expect(mergeHealthRecordData(previous, healthRecordInputSchema.parse({ ...input, referenceRange: "< 0,45 syntetisk enhet" }))).toMatchObject({ ...previous, referenceRange: "< 0,45 syntetisk enhet" });
    expect(mergeHealthRecordData(previous, healthRecordInputSchema.parse({ ...input, referenceRange: null })).referenceRange).toBeNull();
    expect(healthRecordInputSchema.safeParse({ ...input, kind: "condition", referenceRange: "< 0,45" }).success).toBe(false);
  });
  it("requires compatible subtypes and rejects ownership and arbitrary JSON", () => {
    for (const input of [{kind:"regimen",name:"Ukjent"},{kind:"preference",name:"Mat",subtype:"medication"},{kind:"condition",name:"Navn",userId:"other"},{kind:"goal",name:"Navn",details:{original:"changed"}}]) expect(healthRecordInputSchema.safeParse(input).success).toBe(false);
    expect(healthRecordInputSchema.safeParse({kind:"archive",name:"Uavklart",needsReview:true}).success).toBe(true);
  });
  it("retains legacy source and original JSON while merging typed corrections", () => {
    const old={name:"Før",source:{provider:"prototype",externalId:"synthetic"},details:{original:{raw:"synthetic"},frequency:"daglig"},value:5,unit:"mg"};
    const next=mergeHealthRecordData(old,healthRecordInputSchema.parse({kind:"regimen",subtype:"supplement",name:"Etter",dose:null,unit:null,frequency:null}));
    expect(next).toMatchObject({name:"Etter",source:old.source,details:{original:old.details.original,dose:null,frequency:null},value:null,unit:null});
  });
});

describe("conservative health classification",()=>{
  const record=(name:string,kind="archive",details={})=>({id:"synthetic",name,kind,notes:"",source:{provider:"demo" as const},details});
  it("separates an allergy test from a stated allergy without diagnosing",()=>{
    expect(classifyHealthRecord(record("Syntetisk allergiprøve"))).toMatchObject({kind:"lab",needsReview:false});
    expect(classifyHealthRecord(record("Oppgitt allergi mot syntetisk stoff","condition"))).toMatchObject({kind:"condition",needsReview:false});
  });
  it("only classifies regimens and preferences from explicit content",()=>{
    expect(classifyHealthRecord(record("Vitamin D kosttilskudd"))).toMatchObject({kind:"regimen",subtype:"supplement"});
    expect(classifyHealthRecord(record("Legemiddel syntetisk"))).toMatchObject({kind:"regimen",subtype:"medication"});
    expect(classifyHealthRecord(record("Matpreferanse vegetarisk"))).toMatchObject({kind:"preference",subtype:"food"});
    expect(classifyHealthRecord(record("Treningspreferanse gåtur"))).toMatchObject({kind:"preference",subtype:"training"});
  });
  it("keeps unknown details, old programs and undated activity for review",()=>{
    for(const row of [record("Ukjent helsedetalj"),record("Fire ukers treningsopplegg"),record("Gåtur uten kjent tidspunkt"),record("Uklart", "archive", {collection:"nutrition_preferences"})])expect(classifyHealthRecord(row).needsReview).toBe(true);
    expect(classifyHealthRecord(record("Syntetisk mål","goal"))).toMatchObject({kind:"goal",needsReview:false});
  });
  it("preserves established goals and explicit subtypes and flags negated contradictions",()=>{
    expect(classifyHealthRecord(record("Mål om å vurdere vitamin D","goal"))).toMatchObject({kind:"goal",needsReview:false});
    const medication={...record("Syntetisk legemiddel","regimen"),subtype:"medication" as const,notes:"Tar ikke kosttilskudd"};
    expect(classifyHealthRecord(medication)).toMatchObject({kind:"regimen",subtype:"medication",needsReview:true});
    expect(classifyHealthRecord({...record("Syntetisk vitamin","regimen"),subtype:"medication" as const})).toMatchObject({kind:"regimen",subtype:"medication",needsReview:true});
  });
  it("places explicit quantified P-/S-IgE tests in labs despite a legacy allergy category",()=>{
    for(const name of ["P-IgE syntetisk teststoff","S-IgE syntetisk panel"]){
      const test={...record(name,"condition",{original:{detail_type:"allergy",synthetic:true}}),value:"< 0,10",unit:"syntetisk enhet"};
      expect(classifyHealthRecord(test)).toMatchObject({kind:"lab",needsReview:false});
    }
    expect(classifyHealthRecord({...record("Oppgitt syntetisk allergi","condition"),value:0.1,unit:"syntetisk enhet"})).toMatchObject({kind:"condition"});
  });
});
