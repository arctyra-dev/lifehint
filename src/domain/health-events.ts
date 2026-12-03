import { z } from 'zod';
import { factorSchema, symptomSchema } from '@/contracts';

const date=z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value=>{
  const parsed=new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
},'Ugyldig dato.');
const normalized=(value:string)=>value.trim().toLocaleLowerCase('nb-NO').normalize('NFKC');
const uniqueConcepts=(values:Array<{code:string;label:string}>)=>new Set(values.map(value=>normalized(value.code))).size===values.length&&new Set(values.map(value=>normalized(value.label))).size===values.length;
export const healthEventActionSchema=z.object({id:z.string().uuid(),title:z.string().trim().min(1).max(200),details:z.string().max(2000).default('')}).strict();
const fields={
  type:z.enum(['illness','injury','other']),title:z.string().trim().min(1).max(200),startDate:date,endDate:date.nullable().optional(),notes:z.string().max(8000).default(''),
  symptoms:z.array(symptomSchema).max(40).default([]).refine(uniqueConcepts,'Symptomet er allerede valgt.'),
  factors:z.array(factorSchema).max(80).default([]).refine(uniqueConcepts,'Faktoren er allerede valgt.'),
  actions:z.array(healthEventActionSchema).max(40).default([]).refine(values=>new Set(values.map(value=>value.id)).size===values.length,'Tiltaket er allerede lagt til.'),
};
const validRange=(input:{startDate:string;endDate?:string|null})=>!input.endDate||input.endDate>=input.startDate;
export const healthEventInputSchema=z.object({...fields,requestId:z.string().uuid().optional()}).strict().refine(validRange,{message:'Sluttdato må følge startdato.',path:['endDate']});
export const healthEventPatchSchema=z.object({...fields,requestId:z.string().uuid(),expectedRevision:z.number().int().positive()}).strict().refine(validRange,{message:'Sluttdato må følge startdato.',path:['endDate']});
export type HealthEventInput=z.input<typeof healthEventInputSchema>;
export type HealthEventPatch=z.input<typeof healthEventPatchSchema>;
