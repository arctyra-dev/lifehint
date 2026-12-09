import { z } from "zod";

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {const parsed=new Date(value+"T12:00:00Z");return !Number.isNaN(parsed.valueOf())&&parsed.toISOString().slice(0,10)===value;},"Ugyldig dato");
const text=z.string().max(200).nullable().optional();
const value=z.union([z.number().finite(),z.string().max(1000),z.null()]).optional();
const common={name:z.string().trim().min(1).max(200),notes:z.string().max(8000).default(""),date:date.nullable().optional(),needsReview:z.boolean().optional(),reviewedImportConflict:z.boolean().optional()};
export const goalCategorySchema=z.enum(["training","nutrition","weight","other"]).nullable();
export const preferenceStanceSchema=z.enum(["prefer","avoid"]).nullable();
export const preferencePrioritySchema=z.enum(["high","normal","low"]).nullable();
const preferenceMetadata={preferenceStance:preferenceStanceSchema.optional(),preferencePriority:preferencePrioritySchema.optional()};
const recordDates={startedOn:date.nullable().optional(),stoppedOn:date.nullable().optional()};
export const healthRecordDatesSchema=z.object(recordDates).superRefine((input,context)=>{
  if(input.startedOn&&input.stoppedOn&&input.stoppedOn<input.startedOn)context.addIssue({code:"custom",path:["stoppedOn"],message:"Sluttdato må være etter eller lik startdato."});
});
export const healthPreferenceMetadataPatchSchema=z.object({operation:z.literal("preference-metadata"),expectedRevision:z.number().int().positive(),...preferenceMetadata}).strict().refine(input=>input.preferenceStance!==undefined||input.preferencePriority!==undefined,"Velg en preferanseverdi.");
export type HealthPreferenceMetadataPatch=z.infer<typeof healthPreferenceMetadataPatchSchema>;
export const healthRecordInputSchema=z.discriminatedUnion("kind",[
  z.object({...common,kind:z.literal("condition"),severity:text,frequency:text,...recordDates}).strict(),
  z.object({...common,kind:z.literal("regimen"),subtype:z.enum(["medication","supplement"]),dose:value,unit:text,frequency:text,intakeTime:text,...recordDates}).strict(),
  z.object({...common,kind:z.literal("lab"),value,unit:text,operator:z.string().max(30).nullable().optional(),referenceRange:text,labGroupId:z.string().uuid().nullable().optional()}).strict(),
  z.object({...common,kind:z.literal("goal"),goalCategory:goalCategorySchema.optional()}).strict(),
  z.object({...common,kind:z.literal("preference"),subtype:z.enum(["food","training"]),...preferenceMetadata}).strict(),
  z.object({...common,kind:z.literal("archive"),needsReview:z.literal(true)}).strict(),
]).superRefine((input,context)=>{
  if(input.kind!=="condition"&&input.kind!=="regimen")return;
  if(input.startedOn&&input.stoppedOn&&input.stoppedOn<input.startedOn)context.addIssue({code:"custom",path:["stoppedOn"],message:"Sluttdato må være etter eller lik startdato."});
});
export type HealthRecordInput=z.infer<typeof healthRecordInputSchema>;

/** Only explicit typed metadata is merged; legacy text and import values never supply defaults. */
export function mergeHealthMetadata(previous:Record<string,unknown>,metadata:{goalCategory?:z.infer<typeof goalCategorySchema>;preferenceStance?:z.infer<typeof preferenceStanceSchema>;preferencePriority?:z.infer<typeof preferencePrioritySchema>}):Record<string,unknown>{
  const entries=Object.entries(metadata).filter(([,value])=>value!==undefined);
  if(!entries.length)return previous;
  const details={...(typeof previous.details==="object"&&previous.details&&!Array.isArray(previous.details)?previous.details:{})};
  return {...previous,details:{...details,...Object.fromEntries(entries)}};
}

/** Edits replace only typed fields; original import details and identity remain server-owned. */
export function mergeHealthRecordData(previous:Record<string,unknown>,input:HealthRecordInput):Record<string,unknown>{
  const next:Record<string,unknown>={...previous,name:input.name,notes:input.notes,...(input.date!==undefined?{date:input.date}:{})};
  if(input.kind==="lab")for(const key of ["value","unit","operator","referenceRange"] as const)if(input[key]!==undefined)Object.assign(next,{[key]:input[key]});
  if(input.kind==="regimen"){
    const details={...(typeof previous.details==="object"&&previous.details&&!Array.isArray(previous.details)?previous.details:{})};
    for(const key of ["dose","frequency","intakeTime"] as const)if(input[key]!==undefined)Object.assign(details,{[key]:input[key]});
    Object.assign(next,{details,...(input.dose!==undefined?{value:input.dose}:{}),...(input.unit!==undefined?{unit:input.unit}:{})});
  }
  if(input.kind==="condition"||input.kind==="regimen"){
    const details:Record<string,unknown>={...(typeof next.details==="object"&&next.details&&!Array.isArray(next.details)?next.details:{})};
    for(const key of ["frequency","startedOn","stoppedOn"] as const)if(input[key]!==undefined)Object.assign(details,{[key]:input[key]});
    if(input.kind==="condition"&&input.severity!==undefined)Object.assign(details,{severity:input.severity});
    if(input.startedOn!==undefined||input.stoppedOn!==undefined){
      healthRecordDatesSchema.parse({startedOn:input.startedOn,stoppedOn:input.stoppedOn});
      // An omitted, malformed historical date is unknown, not a confirmed range endpoint.
      // Preserve its source text while validating the supplied dates and any known counterpart.
      healthRecordDatesSchema.parse({
        startedOn:date.safeParse(details.startedOn).success?details.startedOn:undefined,
        stoppedOn:date.safeParse(details.stoppedOn).success?details.stoppedOn:undefined,
      });
    }
    if(Object.keys(details).length||Object.hasOwn(previous,"details"))Object.assign(next,{details});
  }
  return input.kind==="goal"?mergeHealthMetadata(next,{goalCategory:input.goalCategory}):input.kind==="preference"?mergeHealthMetadata(next,{preferenceStance:input.preferenceStance,preferencePriority:input.preferencePriority}):next;
}
