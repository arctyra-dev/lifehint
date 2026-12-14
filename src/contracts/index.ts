import { z } from "zod";
import type { LabResultGroup } from '../domain/lab-groups';
export type { LabResultGroup } from '../domain/lab-groups';
import type { ActivityWorkout } from "../domain/workouts";
export type { WorkoutTemplate, WorkoutTemplateSummary, ActivityWorkout, WorkoutDetail, WorkoutProgram, WorkoutExercise, WorkoutFormat } from "../domain/workouts";
export type { Exercise, ExercisePage, ExerciseCreateInput } from "../domain/exercises";

export const localDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export type LocalDate = z.infer<typeof localDateSchema>;
export type EntryKind = "day" | "night";
export type SourceKind = "garmin" | "manual" | "sheet" | "prototype" | "demo" | "met" | "frost";
export type JobState = "queued" | "running" | "succeeded" | "failed" | "cancelled";

export interface SourceRef { provider: SourceKind; externalId?: string; importedAt?: string; knownAt?: string; label?: string }
export interface Metric { code: string; label: string; value: number | null; unit: string; date: LocalDate; source: SourceRef; baseline?: number | null; delta?: number | null; coverage?: number; quality?: string }
export const factorSchema = z.object({ id: z.string().optional(), code: z.string().min(1).max(100), label: z.string().min(1).max(120), value: z.union([z.boolean(), z.number(), z.string().max(500), z.null()]), unit: z.string().max(40).optional(), time: z.string().max(40).nullable().optional() });
export type FactorLog = z.infer<typeof factorSchema>;
export const symptomSchema = z.object({ id: z.string().optional(), code: z.string().min(1).max(100), label: z.string().min(1).max(120), severity: z.number().int().min(1).max(5).nullable().optional(), notes: z.string().max(2000).optional() });
export type SymptomLog = z.infer<typeof symptomSchema>;
export const sleepingArrangementSchema = z.enum(["alone", "shared_room", "shared_bed"]);
export type SleepingArrangement = z.infer<typeof sleepingArrangementSchema>;
export const entryInputSchema = z.object({ date: localDateSchema, kind: z.enum(["day", "night"]), sleepingArrangement: sleepingArrangementSchema.nullable().optional(), energy: z.number().int().min(1).max(5).nullable().optional(), quality: z.number().int().min(1).max(5).nullable().optional(), note: z.string().max(8000).default(""), factors: z.array(factorSchema).max(80).default([]), symptoms: z.array(symptomSchema).max(40).default([]), placeId: z.string().uuid().nullable().optional(), placeVersionId: z.string().uuid().nullable().optional(), expectedRevision: z.number().int().nonnegative().optional(), requestId: z.string().uuid(), rememberedLater: z.boolean().default(false), captureRefs:z.array(z.object({captureId:z.string().uuid(),itemIds:z.array(z.string().uuid()).min(1).max(80)}).strict()).max(20).optional() }).refine(value => value.kind === "night" || value.sleepingArrangement == null, { path: ["sleepingArrangement"], message: "Soveforhold kan bare angis for natten." });
export type EntryInput = z.infer<typeof entryInputSchema>;
export type TimeZoneSource = "place" | "profile" | "legacy_fallback";
export interface RegistrationContext { placeId: string | null; placeVersionId: string | null; timeZone: string; timeZoneSource: TimeZoneSource; source: "entry" | "stay" | "default" | "unknown" | "ambiguous" }
export interface DailyEntry extends Omit<EntryInput, "expectedRevision" | "requestId"> { id: string; revision: number; createdAt: string; updatedAt: string; source: SourceRef; timeZone?: string; timeZoneSource?: TimeZoneSource }
export type SleepRestlessness = "EXCELLENT" | "GOOD" | "FAIR" | "POOR";
export interface SleepSession { id: string; nightDate: LocalDate; startAt: string | null; endAt: string | null; durationSeconds: number | null; score: number | null; deepSeconds?: number | null; lightSeconds?: number | null; remSeconds?: number | null; awakeSeconds?: number | null; timeZone?: string; restlessness?: SleepRestlessness; source: SourceRef }
export interface Activity { id: string; name: string; type: string; startAt: string; durationSeconds: number; distanceMeters: number | null; averageHeartRate?: number | null; source: SourceRef; workout?: ActivityWorkout }
export interface HealthEvent { importConflict?: boolean; id: string; type: "illness" | "injury" | "other"; title: string; startDate: LocalDate; endDate: LocalDate | null; notes: string; symptoms?: SymptomLog[]; factors?: FactorLog[]; actions?: { id: string; title: string; details: string }[]; revision?: number; source: SourceRef }
export interface GeocodingSelection { provider: "mapbox" | "photon"; featureId: string; address: string }
export interface PlaceSearchResult extends GeocodingSelection { latitude: number; longitude: number; timeZone: string }
export interface Place { id: string; name: string; latitude: number | null; longitude: number | null; timeZone: string; favorite: boolean; archived: boolean; version: number; isDefault?: boolean; geocoding?: GeocodingSelection | null }
export const placeInputSchema = z.object({ name: z.string().min(1).max(120), latitude: z.number().min(-90).max(90).nullable(), longitude: z.number().min(-180).max(180).nullable(), timeZone: z.string().min(1).optional(), favorite: z.boolean().default(true), isDefault: z.boolean().optional(), geocoding: z.object({provider:z.enum(["mapbox","photon"]),featureId:z.string().min(1).max(500),address:z.string().min(1).max(1000)}).nullable().optional() });
export interface Stay { id: string; placeId: string; placeVersionId?: string; placeName?: string; timeZone?: string; startAt: string; endAt: string | null; kind: "day" | "night" | "both"; confirmed: boolean }
export interface WeatherDailyPeriod { timeWindow:{startAt:string;endAt:string}; temperatureMin:number|null; temperatureMax:number|null; precipitationTotal:number|null; precipitationCoveredHours:number; expectedHours:number; maxMeanWindSpeed:number|null; meanAirPressure:number|null; meanCloudCover:number|null; sampleCount:number; temporalCoverage:number }
export interface WeatherDailySegment { placeVersionId:string; stayId?:string; timeZone?:string; placeName:string; timeWindow:{startAt:string;endAt:string}; measured:WeatherDailyPeriod|null; forecast:WeatherDailyPeriod|null }
export interface WeatherDailySummary { version:1; date:LocalDate; timeZone:string; timeWindow:{startAt:string;endAt:string}; segments:WeatherDailySegment[] }
export interface WeatherView { type: "forecast" | "observed" | "manual"; source: "met" | "frost" | "manual"; placeName: string; date: LocalDate; temperature: number | null; cloudCover: number | null; precipitation: number | null; windSpeed: number | null; airPressure?: number | null; coverage: number; fetchedAt: string; label: string; kind?: EntryKind; observedAt?: string; timeZone?: string; temporalCoverage?: number; timeWindow?: {startAt:string;endAt:string}; attribution?: string; dailySummary?:WeatherDailySummary }
export type MoonPhase = "new" | "waxing_crescent" | "first_quarter" | "waxing_gibbous" | "full" | "waning_gibbous" | "last_quarter" | "waning_crescent";
export interface MoonView { phase: MoonPhase; illuminationPercent: number; referenceAt: string; timeZone: string; calculation: "astronomy-engine-2.1.19" }
export interface GarminHrvContext {
  status: "BALANCED" | "UNBALANCED" | "LOW" | "POOR" | null;
  baseline: { lower: number; upper: number } | null;
}
export interface DayView { personalFactors?: FactorDefinition[]; date: LocalDate; kind: EntryKind; entry: DailyEntry | null; metrics: Metric[]; sleep: SleepSession | null; activities: Activity[]; weather: WeatherView | null; moon?: MoonView | null; events: HealthEvent[]; registrationContext?: RegistrationContext; stays?: Stay[]; garminHrv?: GarminHrvContext | null }
export interface Insight { id: string; date: LocalDate; title: string; text: string; category: "observation" | "possible_relationship" | "insufficient_data"; metrics: Metric[]; sourceRefs: SourceRef[]; coverage: number; generatedAt: string; version: number; superseded: boolean; aiGenerated: boolean }
export interface ConnectionView { id: string; provider: string; status: "connected" | "disconnected" | "expired" | "error"; lastSyncedAt: string | null; expiresAt: string | null; error: string | null }
export interface JobView { id: string; kind: string; status: JobState; progress: number; message: string | null; createdAt: string; updatedAt: string }
export interface UserProfile { userId: string; displayName: string; timeZone: string; isDemo: boolean; mfaEnabled: boolean; aiConsent: boolean; autoLog: boolean; defaultPlaceId?: string | null; birthDate?: LocalDate | null; biologicalSex?: "female" | "male" | null; defaultSleepingArrangement?: SleepingArrangement | null }
export interface BudgetView { limitUsd: number; spentUsd: number; reservedUsd: number; month: string }
export interface SessionView { user: { id: string; email: string } | null; profile: UserProfile | null; capabilities: { openai: boolean; garmin: boolean; frost: boolean; webmcp?: boolean }; budget: BudgetView | null; mfa?: { required: boolean; factors: { id: string; label: string }[] } }
export interface DashboardView { date: LocalDate; profile: UserProfile; metrics: Metric[]; entry: DailyEntry | null; sleep: SleepSession | null; activities: Activity[]; weather: WeatherView | null; moon?: MoonView | null; insight: Insight | null; recentEvents: HealthEvent[]; connections: ConnectionView[]; jobs: JobView[] }
export interface DayContextView { metrics: Metric[]; insight: Insight | null; connections: ConnectionView[] }
export type HealthGoalCategory = "training" | "nutrition" | "weight" | "other";
export type HealthPreferenceStance = "prefer" | "avoid";
export type HealthPreferencePriority = "high" | "normal" | "low";
export interface ClinicalRecordDetails extends Record<string, unknown> { severity?: string | null; startedOn?: string | null; stoppedOn?: string | null; goalCategory?: HealthGoalCategory | null; preferenceStance?: HealthPreferenceStance | null; preferencePriority?: HealthPreferencePriority | null }
export interface ClinicalRecord { id: string; kind: string; subtype?: "medication" | "supplement" | "food" | "training" | null; revision?: number; needsReview?: boolean; labGroupId?: string | null; reviewedMapping?: { kind: "symptom-definition"; definitionId: string } | { kind: "event-symptom"; eventId: string } | { kind: "workout-exercise"; templateId: string; exerciseIndex: number }; name: string; value?: string | number | null; unit?: string | null; operator?: string | null; referenceRange?: string | null; date?: string | null; notes: string; source: SourceRef; details?: ClinicalRecordDetails }
export interface ProfileView { profile: UserProfile; conditions: ClinicalRecord[]; regimens: ClinicalRecord[]; labResults: ClinicalRecord[]; labGroups?: LabResultGroup[]; goals: ClinicalRecord[]; preferences: ClinicalRecord[]; archive: ClinicalRecord[] }
export interface CaptureItem { id: string; type: "factor" | "symptom" | "note" | "energy" | "place" | "medical"; date: LocalDate | null; kind: EntryKind | null; label: string; value: unknown; status: "saved" | "draft" | "dismissed"; clarification: string | null; recordId?: string | null }
export interface CaptureView { id: string; status: "queued" | "transcribing" | "extracting" | "needs_clarification" | "saved" | "failed" | "undone"; date: LocalDate; kind: EntryKind; transcript: string | null; items: CaptureItem[]; error: string | null; createdAt: string; updatedAt: string }
export interface ApiError { code: string; message: string; details?: unknown }
export type ApiResponse<T> = { data: T; error?: never } | { error: ApiError; data?: never };

export interface FactorDefinition { code: string; label: string; group: string; periods: EntryKind[] }
export const DEFAULT_FACTORS: FactorDefinition[] = [
  { code: "caffeine_late", label: "Sent koffein", group: "Mat og drikke", periods: ["day"] },
  { code: "alcohol", label: "Alkohol", group: "Mat og drikke", periods: ["day"] },
  { code: "late_meal", label: "Sent måltid", group: "Mat og drikke", periods: ["day"] },
  { code: "exercise", label: "Trening", group: "Aktivitet", periods: ["day"] },
  { code: "soreness", label: "Stølhet", group: "Aktivitet", periods: ["day"] },
  { code: "nap", label: "Dagshvile", group: "Aktivitet", periods: ["day"] },
  { code: "stress", label: "Mentalt stress", group: "Dagen", periods: ["day"] },
  { code: "social", label: "Sosial dag", group: "Dagen", periods: ["day"] },
  { code: "gray_weather", label: "Opplevd gråvær", group: "Omgivelser", periods: ["day"] },
  { code: "warm", label: "Varmt", group: "Omgivelser", periods: ["day"] },
  { code: "light_bedroom", label: "Lyst soverom", group: "Søvn", periods: ["night"] },
  { code: "restless_sleep", label: "Huskede oppvåkninger", group: "Søvn", periods: ["night"] },
  { code: "night_toilet", label: "Toalettbesøk om natten", group: "Søvn", periods: ["night"] },
  { code: "bedroom_noise", label: "Lyd på soverommet", group: "Søvn", periods: ["night"] },
  { code: "bedroom_temperature", label: "Temperatur på soverommet", group: "Søvn", periods: ["night"] }
];
export interface InsightListItem { id: string; date: LocalDate; title: string; text: string; category: Insight["category"]; coverage: number; generatedAt: string; version: number; superseded: boolean; aiGenerated: boolean }
export interface InsightListPage { insights: InsightListItem[]; nextCursor: string | null }
