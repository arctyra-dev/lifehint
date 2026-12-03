import {z} from "zod";

const actualCount=z.number().int().min(0).max(200);
const weight=z.number().min(0).max(1000);
export const workoutExecutionExerciseSchema=z.object({
  exerciseIndex:z.number().int().min(0).max(79),
  weightKg:weight.optional(),sets:z.number().int().min(0).max(30).optional(),
  repetitions:actualCount.optional(),repetitionMode:z.literal("to_failure").optional(),
  durationSeconds:z.number().int().min(0).max(14400).optional(),
  dropset:z.object({steps:z.array(z.object({weightKg:weight.optional(),repetitions:actualCount.optional()}).strict()).min(1).max(10)}).strict().optional(),
}).strict().refine(value=>value.repetitions===undefined||value.repetitionMode===undefined,{path:["repetitions"],message:"Velg antall repetisjoner eller til utmattelse."});
const timeZone=z.string().min(1).max(100).refine(value=>{try{new Intl.DateTimeFormat("nb-NO",{timeZone:value});return !/^[+-]/.test(value);}catch{return false;}},{message:"Velg en gyldig tidssone."});
const editable={observedAt:z.iso.datetime({offset:true}),timeZone,notes:z.string().trim().max(4000),exercises:z.array(workoutExecutionExerciseSchema).max(80).refine(values=>new Set(values.map(v=>v.exerciseIndex)).size===values.length,{message:"Hver øvelse kan registreres én gang."}),activityId:z.string().uuid().nullable(),requestId:z.string().uuid()};
export const workoutExecutionInputSchema=z.object({versionId:z.string().uuid(),...editable}).strict();
export const workoutExecutionUpdateSchema=z.object({versionId:z.string().uuid().optional(),...editable,expectedRevision:z.number().int().positive()}).strict();
export const workoutExecutionDeleteSchema=z.object({expectedRevision:z.number().int().positive(),requestId:z.string().uuid()}).strict();
export type WorkoutExecutionInput=z.infer<typeof workoutExecutionInputSchema>;
export type WorkoutExecutionUpdateInput=z.infer<typeof workoutExecutionUpdateSchema>;
export type WorkoutExecutionDeleteInput=z.infer<typeof workoutExecutionDeleteSchema>;
export type WorkoutExecution=Omit<WorkoutExecutionInput,"requestId">&{id:string;templateId:string;versionNumber:number;templateName:string;localDate:string;revision:number;createdAt:string;knownAt:string};
