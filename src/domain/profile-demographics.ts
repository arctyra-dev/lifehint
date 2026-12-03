import { z } from "zod";
import { sleepingArrangementSchema } from '../contracts';

/** Gregorian date only, without timezone conversion or JS date rollover. */
export const birthDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  if (value < "0001-01-01") return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Oppgi en gyldig fødselsdato.");
export const biologicalSexSchema = z.enum(["female", "male"]);
export type BiologicalSex = z.infer<typeof biologicalSexSchema>;
export const profilePatchSchema = z.object({
  displayName: z.string().max(120).optional(),
  timeZone: z.string().optional(),
  aiConsent: z.boolean().optional(),
  autoLog: z.boolean().optional(),
  birthDate: birthDateSchema.nullable().optional(),
  biologicalSex: biologicalSexSchema.nullable().optional(),
  defaultSleepingArrangement: sleepingArrangementSchema.nullable().optional(),
}).strict();
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export function profileLocalDate(timeZone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Completed years. A February 29 birthday advances on March 1 in nonleap years. */
export function ageOnDate(birthDate: string | null | undefined, localDate: string): number | null {
  if (!birthDate || !birthDateSchema.safeParse(birthDate).success || !birthDateSchema.safeParse(localDate).success || birthDate > localDate) return null;
  return Number(localDate.slice(0, 4)) - Number(birthDate.slice(0, 4)) - (localDate.slice(5) < birthDate.slice(5) ? 1 : 0);
}
