import type { ClinicalRecord } from "../contracts";
import { healthRecordDatesSchema } from "./health-records";
import { clinicalChoiceOptions } from "./clinical-choice-options";

export type HealthRecordFactKey = "severity" | "frequency" | "intakeTime" | "startedOn" | "stoppedOn";
export interface HealthRecordFact { key: string; label: string; value: string; unconfirmed?: boolean }
const legacyKeys: Record<HealthRecordFactKey,string> = { severity:"severity",frequency:"frequency",intakeTime:"intake_time",startedOn:"started_on",stoppedOn:"stopped_on" };
const labels: Record<HealthRecordFactKey,string> = { severity:"Alvorlighetsgrad",frequency:"Hyppighet",intakeTime:"Inntakstid",startedOn:"Startdato",stoppedOn:"Sluttdato" };
function text(value: unknown): string { return typeof value === "string" || typeof value === "number" && Number.isFinite(value) ? String(value).trim() : ""; }

/** Exact documented field mapping only. Canonical null is a deliberate removal. */
export function healthRecordFact(record: ClinicalRecord,key: HealthRecordFactKey): HealthRecordFact | null {
  const details=record.details ?? {};
  if(Object.hasOwn(details,key)){
    const value=text(details[key]);
    const invalidDate=(key==="startedOn"||key==="stoppedOn")&&!healthRecordDatesSchema.safeParse({[key]:value}).success;
    const unmatchedChoice=(key==="severity"||key==="frequency")&&!clinicalChoiceOptions(record.kind,key).some(option=>option.value===value);
    return value ? {key,label:labels[key],value,...(invalidDate||unmatchedChoice?{unconfirmed:true}:{})} : null;
  }
  const original=details.original;
  if(!original || typeof original!=="object" || Array.isArray(original))return null;
  const value=text((original as Record<string,unknown>)[legacyKeys[key]]);
  return value ? {key,label:labels[key],value,unconfirmed:true} : null;
}

export function healthRecordFacts(record: ClinicalRecord): HealthRecordFact[] {
  const facts:HealthRecordFact[]=[];
  if(record.kind==="condition"){
    const severity=healthRecordFact(record,"severity");if(severity)facts.push(severity);
  }
  if(record.kind==="regimen"){
    const dose=text(Object.hasOwn(record.details??{},"dose")?record.details?.dose:record.value);
    if(dose)facts.push({key:"dose",label:"Dose",value:`${dose}${record.unit?` ${record.unit}`:" · enhet ukjent"}`});
    const intake=healthRecordFact(record,"intakeTime");if(intake)facts.push(intake);
  }
  if(record.kind==="condition"||record.kind==="regimen"){
    for(const key of ["frequency","startedOn","stoppedOn"] as const){const fact=healthRecordFact(record,key);if(fact)facts.push(fact);}
  }else if(record.value!==null&&record.value!==undefined&&record.value!==""){
    facts.push({key:"value",label:record.kind==="lab"?"Resultat":"Verdi",value:`${record.operator?`${record.operator} `:""}${String(record.value)}${record.unit?` ${record.unit}`:record.kind==="lab"?" · enhet ukjent":""}`});
  }
  const referenceRange = record.kind === "lab" ? text(record.referenceRange) : "";
  if (referenceRange) facts.push({ key: "referenceRange", label: "Referanseområde", value: referenceRange });
  return facts;
}

/** Legacy date text stays visible as unconfirmed text, never as an editable confirmed date. */
export function editableHealthFact(record: ClinicalRecord | undefined,key: HealthRecordFactKey): string {
  if(!record)return "";
  const fact=healthRecordFact(record,key);
  if(!fact || (key==="startedOn"||key==="stoppedOn")&&fact.unconfirmed)return "";
  return fact.value;
}
