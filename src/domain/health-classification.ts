import type { ClinicalRecord } from "../contracts";
export interface HealthClassification {kind:"condition"|"regimen"|"lab"|"goal"|"preference"|"archive";subtype?:"medication"|"supplement"|"food"|"training";needsReview:boolean;reason:string}
/** A placement suggestion only. Never infers a condition from a test or a completed activity from a plan. */
export function classifyHealthRecord(record:ClinicalRecord):HealthClassification{
  const original=record.details?.original;
  const explicit=original&&typeof original==="object"&&!Array.isArray(original)?original as Record<string,unknown>:{};
  const content=[record.name,record.notes,explicit.detail_type,explicit.type].filter(value=>typeof value==="string").join(" ").toLowerCase();
  if(record.kind==="goal")return {kind:"goal",needsReview:false,reason:"Eksisterende mål beholdes."};
  const supplement=/kosttilskudd|supplement|\bvitamin\b/.test(content);
  const medication=/legemiddel|medication|\bmedicine\b/.test(content);
  const food=/matpreferanse|food.?preference/.test(content);
  const training=/treningspreferanse|training.?preference/.test(content);
  const negated=/\b(?:ikke|ingen|uten|not|no)\b.{0,50}(?:kosttilskudd|supplement|vitamin|legemiddel|medication|medicine|allergi|preferanse)/.test(content);
  if(record.kind==="regimen"&&(record.subtype==="medication"||record.subtype==="supplement")){
    const conflict=negated||(record.subtype==="medication"?supplement:medication);
    return {kind:"regimen",subtype:record.subtype,needsReview:conflict,reason:conflict?"Eksplisitt underkategori beholdes; motstridende eller negert innhold krever gjennomgang.":"Eksplisitt underkategori beholdes."};
  }
  if(record.kind==="preference"&&(record.subtype==="food"||record.subtype==="training")){
    const conflict=negated||(record.subtype==="food"?training:food);
    return {kind:"preference",subtype:record.subtype,needsReview:conflict,reason:conflict?"Eksplisitt preferanse beholdes; motstridende innhold krever gjennomgang.":"Eksplisitt preferanse beholdes."};
  }
  if(negated||(supplement&&medication)||(food&&training))return {kind:["condition","regimen","lab","preference"].includes(record.kind)?record.kind as HealthClassification["kind"]:"archive",needsReview:true,reason:"Negert eller motstridende innhold krever gjennomgang før eventuell flytting."};
  if(/treningsopplegg|treningsprogram|workout.?plan|training.?plan|week.?program/.test(content))return {kind:"archive",needsReview:true,reason:"Et treningsopplegg er verken en preferanse eller en bekreftet aktivitet."};
  if(/allergi(?:prøve|test)|allergy.?test|blodprøve|blood.?test|lab_result|laboratory/.test(content)||record.kind==="lab")return {kind:"lab",needsReview:false,reason:"Opplysningen beskriver en undersøkelse eller et prøvesvar, ikke en diagnose."};
  const quantified=typeof record.value==="number"&&Number.isFinite(record.value)||typeof record.value==="string"&&/^\s*(?:[<>≤≥]=?)?\s*\d+(?:[.,]\d+)?\s*$/.test(record.value);
  if(/^(?:p|s)\s*[-–]\s*ige\b/i.test(record.name)&&quantified&&typeof record.unit==="string"&&record.unit.trim())return {kind:"lab",needsReview:false,reason:"Navngitt P-/S-IgE-prøve med verdi og enhet er et prøvesvar. Det utledes ingen allergidiagnose."};
  if(record.kind==="condition"||/oppgitt allergi|known.?allergy/.test(content))return {kind:"condition",needsReview:false,reason:"En oppgitt tilstand beholdes uten å utlede ny diagnose."};
  if(/kosttilskudd|supplement|\bvitamin\b/.test(content))return {kind:"regimen",subtype:"supplement",needsReview:false,reason:"Innholdet oppgir et kosttilskudd."};
  if(/legemiddel|medication|\bmedicine\b/.test(content))return {kind:"regimen",subtype:"medication",needsReview:false,reason:"Innholdet oppgir et legemiddel."};
  if(/matpreferanse|food.?preference/.test(content))return {kind:"preference",subtype:"food",needsReview:false,reason:"Innholdet oppgir en matpreferanse."};
  if(/treningspreferanse|training.?preference/.test(content))return {kind:"preference",subtype:"training",needsReview:false,reason:"Innholdet oppgir en treningspreferanse."};
  return {kind:"archive",needsReview:true,reason:"Innholdet gir ikke sikker plassering. Behold originalen til gjennomgang."};
}
