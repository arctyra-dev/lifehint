import { describe,expect,it } from "vitest";
import type { ClinicalRecord } from "../src/contracts";
import { editableHealthFact,healthRecordFact,healthRecordFacts } from "../src/domain/health-record-facts";
const record=(extra:Partial<ClinicalRecord>={}):ClinicalRecord=>({id:"synthetic",kind:"condition",name:"Syntetisk",notes:"No inferred dates, severity or dosage from notes",source:{provider:"demo",knownAt:"2026-01-01T12:00:00Z"},...extra});
describe("explicit health card facts",()=>{
  it("never uses timestamp, record date, free text or unrelated source keys as start dates",()=>{
    expect(healthRecordFacts(record({date:"2026-02-01",details:{original:{unmapped:"severity: high, 2026-01-01",created_at:"2026-01-01"}}}))).toEqual([]);
  });
  it("does not turn invalid canonical date text into a confirmed date field",()=>{
    const item=record({details:{startedOn:"2026-02-30"}});
    expect(healthRecordFact(item,"startedOn")).toMatchObject({value:"2026-02-30",unconfirmed:true});
    expect(editableHealthFact(item,"startedOn")).toBe("");
  });
  it("marks unmatched severity and frequency choices as historical context without changing values",()=>{
    const legacy=record({details:{severity:"synthetic unmatched severity",frequency:"synthetic unmatched frequency"}});
    expect(healthRecordFact(legacy,"severity")).toMatchObject({value:"synthetic unmatched severity",unconfirmed:true});
    expect(healthRecordFact(legacy,"frequency")).toMatchObject({value:"synthetic unmatched frequency",unconfirmed:true});
    expect(healthRecordFact(record({details:{severity:"Moderat",frequency:"Ofte"}}),"severity")).toEqual({key:"severity",label:"Alvorlighetsgrad",value:"Moderat"});
    expect(healthRecordFact(record({kind:"regimen",details:{frequency:"Ved behov"}}),"frequency")).toEqual({key:"frequency",label:"Hyppighet",value:"Ved behov"});
  });
  it("keeps dose, condition severity, symptom severity and laboratory results separate",()=>{
    expect(healthRecordFacts(record({details:{original:{severity:"synthetic uncertain"}}}))).toEqual([{key:"severity",label:"Alvorlighetsgrad",value:"synthetic uncertain",unconfirmed:true}]);
    expect(healthRecordFacts(record({kind:"regimen",value:0,unit:null,details:{severity:"Wrong kind",frequency:"Daglig",intakeTime:"Morgen"}}))).toEqual([{key:"dose",label:"Dose",value:"0 · enhet ukjent"},{key:"intakeTime",label:"Inntakstid",value:"Morgen"},{key:"frequency",label:"Hyppighet",value:"Daglig"}]);
    expect(healthRecordFacts(record({kind:"lab",value:0,operator:"<",unit:null,details:{severity:"Wrong kind",startedOn:"2026-01-01"}}))).toEqual([{key:"value",label:"Resultat",value:"< 0 · enhet ukjent"}]);
  });
  it("explicit null blocks even valid original values and unknown dates stay unconfirmed",()=>{
    expect(healthRecordFacts(record({details:{severity:null,frequency:null,startedOn:null,stoppedOn:null,original:{severity:"High",frequency:"daily",started_on:"2026-01-01",stopped_on:"2026-02-01"}}}))).toEqual([]);
    const item=record({details:{original:{started_on:"2026-01-01"}}});
    expect(healthRecordFact(item,"startedOn")).toMatchObject({unconfirmed:true});expect(editableHealthFact(item,"startedOn")).toBe("");
  });
  it("displays the measured value and the supplied reference as separate lab facts", () => {
    expect(healthRecordFacts(record({ kind: "lab", value: "0,12", operator: null, unit: "syntetisk enhet", referenceRange: "< 0,45 syntetisk enhet" }))).toEqual([
      { key: "value", label: "Resultat", value: "0,12 syntetisk enhet" },
      { key: "referenceRange", label: "Referanseområde", value: "< 0,45 syntetisk enhet" },
    ]);
  });
});
