import type { CaptureItem, EntryKind } from "../contracts";
import { factorSchema,symptomSchema } from "../contracts";
import type { ProviderUsage, ValidatedCaptureItem } from "../integrations/openai";
import { ProviderError, validDate } from "../integrations/types";

export const OPENAI_RATES = { inputUsdPerMillion: 2, outputUsdPerMillion: 12, audioUsdPerMinute: 0.0045 };
export type PriceRates = Partial<typeof OPENAI_RATES>;
export type CallKind = "extraction" | "explanation" | "transcription";
/** Verified official model/pricing pages on 2026-10-23. Inputs are additionally byte bounded. */
export function callBudget(kind: CallKind, rates: PriceRates = OPENAI_RATES): number {
  if (kind === "transcription") {
    if (!rates.audioUsdPerMinute || rates.audioUsdPerMinute <= 0) throw new Error("OPENAI_PRICING_UNAVAILABLE");
    return rates.audioUsdPerMinute * 1.5;
  }
  if (!rates.inputUsdPerMillion || !rates.outputUsdPerMillion || rates.inputUsdPerMillion <= 0 || rates.outputUsdPerMillion <= 0) throw new Error("OPENAI_PRICING_UNAVAILABLE");
  return (100_000 * rates.inputUsdPerMillion + 4_000 * rates.outputUsdPerMillion) / 1_000_000;
}
type Usage = Pick<ProviderUsage,"inputTokens"|"outputTokens"|"audioSeconds"|"costUsd">;
export function usageCost(usage: Usage | null | undefined, kind: CallKind, rates: PriceRates, reserved: number, measuredAudioSeconds?: number): number {
  let cost: number | null = null;
  if (kind === "transcription") {
    const seconds = usage?.audioSeconds ?? measuredAudioSeconds;
    if (seconds !== undefined && seconds !== null && Number.isFinite(seconds) && seconds >= 0 && rates.audioUsdPerMinute) cost = seconds * rates.audioUsdPerMinute / 60;
  } else if (usage?.inputTokens !== null && usage?.inputTokens !== undefined && usage.outputTokens !== null && usage.outputTokens !== undefined && rates.inputUsdPerMillion && rates.outputUsdPerMillion) {
    cost = (usage.inputTokens * rates.inputUsdPerMillion + usage.outputTokens * rates.outputUsdPerMillion) / 1_000_000;
  }
  // Unknown provider outcomes consume the reserved maximum; never silently release possible spend.
  return cost !== null && Number.isFinite(cost) && cost >= 0 ? Math.ceil(cost * 1e6) / 1e6 : reserved;
}
export function dateOffset(date: string, days: number): string { return new Date(Date.parse(`${validDate(date)}T00:00:00Z`) + days * 86400000).toISOString().slice(0,10); }
export function localDate(at: Date, timeZone: string): string {
  const parts=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(at);
  return `${parts.find(p=>p.type==="year")!.value}-${parts.find(p=>p.type==="month")!.value}-${parts.find(p=>p.type==="day")!.value}`;
}
/** Resolve both local midnights independently; DST days can contain 23 or 25 hours. */
export function localClockTimestamp(date:string,timeZone:string,hour:number):string {
    if(!Number.isInteger(hour)||hour<0||hour>23)throw new Error("INVALID_LOCAL_HOUR");
    const expected=Date.parse(`${validDate(date)}T00:00:00Z`)+hour*3600000;let candidate=expected;
    const formatter=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});
    for(let n=0;n<4;n++){
      const parts=formatter.formatToParts(new Date(candidate));const part=(type:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===type)!.value;
      const local=Date.parse(`${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}Z`);
      if(local===expected)return new Date(candidate).toISOString();candidate+=expected-local;
    }
    throw new Error("AMBIGUOUS_LOCAL_DAY");
}
export function localDayWindow(date:string,timeZone:string):{startAt:string;endAt:string}{
  return {startAt:localClockTimestamp(date,timeZone,0),endAt:localClockTimestamp(dateOffset(date,1),timeZone,0)};
}
export function garminWindow(today: string, hasSynced: boolean) { return {from:dateOffset(today,hasSynced?-6:-89),through:validDate(today)}; }
/** Eight stable UTC slots while the worker runs; overdue slots are not replayed. */
export function garminScheduleSlot(now:Date):string {
  const hour=Math.floor(now.getUTCHours()/3)*3;
  return `${now.toISOString().slice(0,10)}:${String(hour).padStart(2,"0")}`;
}
export function isCancelled(error: unknown): boolean { return !!error && typeof error === "object" && "code" in error && error.code === "JOB_CANCELLED"; }
export function retryDelay(error: unknown, attempts: number): number | undefined {
  if (attempts >= 5 || isCancelled(error)) return undefined;
  if (error instanceof ProviderError && (error.status === 0 || error.status === 429 || error.status >= 500)) return Math.min(86400, Math.max(error.retryAfterSeconds ?? 0, 30 * 2 ** (attempts - 1)));
  if(error && typeof error==="object" && "code" in error && ["40001","40P01","ECONNRESET","ETIMEDOUT","ECONNREFUSED"].includes(String(error.code)))return 30*2**(attempts-1);
  return undefined;
}
export function captureItems(candidates: ValidatedCaptureItem[], date: string, kind: EntryKind, autoLog: boolean): CaptureItem[] {
  return candidates.map(candidate=>{
    const ordinary = candidate.type !== "medical" && candidate.type !== "place";
    let value = candidate.value;
    if (candidate.type === "factor") value={code:candidate.code ?? "unknown",label:candidate.label,value:candidate.value,...(candidate.unit?{unit:candidate.unit}:{})};
    if (candidate.type === "symptom") value={code:candidate.code ?? candidate.label.toLocaleLowerCase("nb"),label:candidate.label,severity:candidate.severity};
    const validValue=candidate.type==="factor"?factorSchema.strict().safeParse(value).success:candidate.type==="symptom"?symptomSchema.strict().safeParse(value).success:true;
    const saved = autoLog && ordinary && validValue && candidate.canAutoSave && candidate.date === date && candidate.kind === kind;
    return {id:crypto.randomUUID(),type:candidate.type,date:candidate.date,kind:candidate.kind,label:candidate.label,value,status:saved?"saved":"draft",clarification:saved?null:candidate.clarification ?? "Kontroller opplysningen før du lagrer."};
  });
}
