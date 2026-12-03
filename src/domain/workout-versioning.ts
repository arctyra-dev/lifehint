import {z} from "zod";
import {workoutExerciseSchema,workoutFormatSchema,type WorkoutExercise,type WorkoutFormat} from "./workouts";

const retainedLabel=z.string().min(1).max(160).refine(value=>value.trim().length>0);
export const workoutVersionCreateSchema=z.object({name:retainedLabel,exercises:z.array(workoutExerciseSchema.safeExtend({name:retainedLabel,description:z.string().max(2000).default("")})).min(1).max(80),format:workoutFormatSchema.optional(),expectedRevision:z.number().int().positive(),requestId:z.string().uuid()}).strict().superRefine((workout,context)=>{
  if(!workout.format||workout.format.type==="standard")return;
  for(const [index,exercise] of workout.exercises.entries()){
    if(exercise.sets!==undefined)context.addIssue({code:"custom",path:["exercises",index,"sets"],message:"AMRAP og intervaller bruker ikke sett per øvelse."});
    if(workout.format.type==="intervals"&&exercise.durationSeconds!==undefined)context.addIssue({code:"custom",path:["exercises",index,"durationSeconds"],message:"Intervaller bruker felles arbeidstid."});
  }
});
export type WorkoutVersionCreateInput=z.infer<typeof workoutVersionCreateSchema>;
export interface WorkoutVersion {
  id:string; templateId:string; version:number; name:string; exercises:WorkoutExercise[];
  format?:WorkoutFormat; exerciseOrder?:number[]; createdAt:string; knownAt:string; origin:string;
}
export interface WorkoutProgramVersion {
  id:string; programId:string; version:number; name:string; createdAt:string; knownAt:string;
  members:{templateId:string;versionId:string;versionNumber:number;name:string}[];
}
