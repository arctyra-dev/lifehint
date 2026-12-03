import { z } from "zod";

export interface Exercise {
  id: string;
  name: string;
  aliases: string[];
  language: "en" | "nb";
  description: string;
  instructions: string[];
  tips: string[];
  category: string | null;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  bodyPart: string | null;
  forceType: string | null;
  mechanic: string | null;
  difficulty: string | null;
  goals: string[];
  tags: string[];
  met: number | null;
  variationGroup: string | null;
  isUnilateral: boolean | null;
  isBodyweight: boolean | null;
  media: { url: string; position: "start" | "peak" | "main" }[];
  source: "repdb" | "community";
  sourceId: string | null;
  credit: { label: string; url: string; licenseName: string; licenseUrl: string };
}

export interface ExercisePage {
  exercises: Exercise[];
  total: number;
  nextOffset: number | null;
  filters: { categories: string[]; equipment: string[]; muscles: string[] };
}

const optionalLabel = z.string().trim().min(1).max(160).nullable().optional();
export const exerciseCreateSchema = z.object({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(2000).default(""),
  aliases: z.array(z.string().trim().min(1).max(160)).max(20).default([]),
  category: optionalLabel,
  equipment: optionalLabel,
  share: z.literal(true),
  requestId: z.string().uuid(),
}).strict();
export type ExerciseCreateInput = z.infer<typeof exerciseCreateSchema>;
export const exerciseQuerySchema = z.object({
  q: z.string().trim().max(160).default(""),
  category: z.string().trim().max(160).optional(),
  equipment: z.string().trim().max(160).optional(),
  muscle: z.string().trim().max(160).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
}).strict();
export type ExerciseQuery = z.input<typeof exerciseQuerySchema>;

/** Plain text stays plain text at rendering. This allowlist only concerns media URLs. */
export function repdbImageUrl(value: string): string {
  const path = value.startsWith("https://exercise-dataset.com/")
    ? value.slice("https://exercise-dataset.com/".length) : value;
  if (!/^images\/flat\/[a-z0-9][a-z0-9_-]*\.webp$/.test(path)) throw new Error("Invalid RepDB media path.");
  return `https://exercise-dataset.com/${path}`;
}
