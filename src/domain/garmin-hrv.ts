import { z } from "zod";
import type { GarminHrvContext, Metric } from "@/contracts";

const summarySchema = z.object({
  calendarDate: z.string(),
  weeklyAvg: z.number().positive(),
  status: z.enum(["BALANCED", "UNBALANCED", "LOW", "POOR"]).nullable().catch(null),
  baseline: z.object({ balancedLow: z.number().nonnegative(), balancedUpper: z.number().positive() }).nullable().catch(null),
});

/** Interpret only same-date Garmin context tied to the displayed average. */
export function garminHrvContext(raw: unknown, reading: Metric | undefined): GarminHrvContext | null {
  const summary = summarySchema.safeParse(raw).data;
  if (!summary || !reading || reading.code !== "hrv_7day" || reading.unit !== "ms" ||
    reading.source.provider !== "garmin" || reading.date !== summary.calendarDate || reading.value !== summary.weeklyAvg) return null;

  const { status, baseline } = summary;
  const range = status !== "POOR" && baseline && baseline.balancedLow < baseline.balancedUpper
    ? { lower: baseline.balancedLow, upper: baseline.balancedUpper }
    : null;
  return status || range ? { status, baseline: range } : null;
}
