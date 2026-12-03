import { z } from "zod";

export const workoutFormatSchema = z.discriminatedUnion("type", [
  z.object({type:z.literal("standard")}).strict(),
  z.object({type:z.literal("amrap"),durationSeconds:z.number().int().min(1).max(14400).optional()}).strict(),
  z.object({type:z.literal("intervals"),workSeconds:z.number().int().min(1).max(3600).optional(),restSeconds:z.number().int().min(0).max(3600).optional(),rounds:z.number().int().min(1).max(99).optional()}).strict(),
]);
export type WorkoutFormat = z.infer<typeof workoutFormatSchema>;

export const workoutGuidanceUrlSchema = z.string().trim().min(1).max(2048).refine(value => {
  if (!/^https?:\/\//i.test(value) || /[\s\p{Cc}]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "http:" || url.protocol === "https:") && !!url.hostname && !url.username && !url.password;
  } catch {
    return false;
  }
}, { message: "Skriv en fullstendig http- eller https-lenke uten brukernavn eller passord." });

export const workoutExerciseSchema = z.object({
  exerciseId: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(""),
  guidanceUrl: workoutGuidanceUrlSchema.optional(),
  weightKg: z.number().finite().min(0).max(1000).optional(),
  sets: z.number().int().min(1).max(30).optional(),
  repetitions: z.number().int().min(1).max(200).optional(),
  repetitionMode: z.literal("to_failure").optional(),
  durationSeconds: z.number().int().min(1).max(14400).optional(),
  dropset: z.union([z.object({
    steps:z.array(z.object({
      weightKg:z.number().min(0).max(1000).optional(),
      repetitions:z.number().int().min(1).max(200).optional(),
    }).strict()).min(1).max(10),
  }).strict(),z.object({
    drops: z.number().int().min(1).max(10).optional(),
    repetitions: z.number().int().min(1).max(200).optional(),
    reductionPercent: z.number().int().min(1).max(90).optional(),
  }).strict()]).optional(),
}).strict().refine(exercise=>exercise.repetitionMode===undefined||exercise.repetitions===undefined,{path:["repetitions"],message:"Velg enten antall repetisjoner eller til utmattelse."});
export const workoutCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  exercises: z.array(workoutExerciseSchema).min(1).max(80),
  format: workoutFormatSchema.optional(),
  programId: z.string().uuid().nullable().optional(),
  requestId: z.string().uuid(),
}).strict().superRefine((workout,context)=>{
  if(!workout.format||workout.format.type==="standard")return;
  for(const [index,exercise] of workout.exercises.entries()){
    if(exercise.sets!==undefined)context.addIssue({code:"custom",path:["exercises",index,"sets"],message:"AMRAP og intervaller gjelder hele økten og bruker ikke sett per øvelse."});
    if(workout.format.type==="intervals"&&exercise.durationSeconds!==undefined)context.addIssue({code:"custom",path:["exercises",index,"durationSeconds"],message:"Intervaller bruker felles arbeidstid for øvelsene."});
  }
});
export const workoutArchiveSchema = z.object({
  archived: z.boolean(), expectedRevision: z.number().int().positive(), requestId: z.string().uuid(),
}).strict();
export const activityWorkoutInputSchema = z.object({
  templateId: z.string().uuid().nullable(), versionId:z.string().uuid().optional(), expectedRevision: z.number().int().nonnegative(), requestId: z.string().uuid(),
}).strict();
export type WorkoutCreateInput = z.infer<typeof workoutCreateSchema>;
export type WorkoutArchiveInput = z.infer<typeof workoutArchiveSchema>;
export const workoutExerciseOrderSchema = z.object({
  exerciseOrder:z.array(z.number().int().min(0).max(79)).min(1).max(80).refine(order=>new Set(order).size===order.length&&order.every(index=>index<order.length),{message:"Velg hver øvelse én gang."}),
  expectedRevision:z.number().int().positive(),requestId:z.string().uuid(),
}).strict();
export type WorkoutExerciseOrderInput = z.infer<typeof workoutExerciseOrderSchema>;
export type ActivityWorkoutInput = z.infer<typeof activityWorkoutInputSchema>;
export const workoutProgramCreateSchema = z.object({
  name: z.string().trim().min(1).max(160), requestId: z.string().uuid(),
}).strict();
export const workoutProgramUpdateSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(), archived: z.boolean().optional(),
  expectedRevision: z.number().int().positive(), requestId: z.string().uuid(),
}).strict().refine(input => input.name !== undefined || input.archived !== undefined, {message:"Velg en endring."});
export const workoutProgramMembershipSchema = z.object({
  programId: z.string().uuid().nullable(), expectedRevision: z.number().int().positive(), requestId: z.string().uuid(),
}).strict();
export type WorkoutExercise = z.infer<typeof workoutExerciseSchema>;
export type WorkoutProgramCreateInput = z.infer<typeof workoutProgramCreateSchema>;
export type WorkoutProgramUpdateInput = z.infer<typeof workoutProgramUpdateSchema>;
export type WorkoutProgramMembershipInput = z.infer<typeof workoutProgramMembershipSchema>;
export interface WorkoutProgram {
  id: string; name: string; archived: boolean; revision: number; createdAt: string; knownAt: string;
}

export interface WorkoutTemplate {
  id: string; name: string; exercises: z.infer<typeof workoutExerciseSchema>[];
  versionId:string; versionNumber:number;
  archived: boolean; revision: number; createdAt: string; knownAt: string; executionCount: number;
  programId?: string | null; programName?: string | null; programArchived?: boolean;
  format?: WorkoutFormat;
  exerciseOrder?: number[];
}
export type WorkoutTemplateSummary = Omit<WorkoutTemplate, "exercises"> & {
  exerciseCount?: number;
  exercisePreview?: { name: string; details: string }[];
};
export interface ActivityWorkout {
  templateId: string | null; templateName: string | null; archived: boolean; revision: number; knownAt: string | null;
  versionId?:string; versionNumber?:number; versionOrigin?:string; executionId?:string;
}
export interface WorkoutActivity {
  id: string; name: string; startAt: string; durationSeconds: number; localDate: string; timeZone: string;
}
export interface WorkoutDetail { template: WorkoutTemplate; activities: WorkoutActivity[]; nextCursor: string | null }
