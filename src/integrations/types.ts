import type { Activity, Metric, SleepSession } from "../contracts";

/** No adapter retries. The durable worker is the sole retry owner, including 429. */
export interface ProviderOptions { fetch?: typeof fetch; now?: () => Date; signal?: AbortSignal }
export interface RawRecord { kind: string; externalId: string; payload: unknown; observedAt?: string; localDate?: string; timeZone?: string }
export interface NormalizedMetric extends Metric { rawDependencies?: readonly string[] }
export interface NormalizedSyncResult { metrics: NormalizedMetric[]; sleepSessions: SleepSession[]; activities: Activity[]; rawRecords: RawRecord[]; cursor?: unknown; warnings: string[] }
export class ProviderError extends Error {
  constructor(public readonly provider: string, public readonly status: number, public readonly retryAfterSeconds: number | null = null, public readonly code = "provider_error") {
    super(`${provider}: ${code} (${status})`); this.name = "ProviderError";
  }
}
export function emptySync(): NormalizedSyncResult { return { metrics: [], sleepSessions: [], activities: [], rawRecords: [], warnings: [] }; }
export function retryAfter(response: Response, now = new Date()): number | null {
  const value = response.headers.get("retry-after");
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.ceil((date - now.getTime()) / 1000)) : null;
}
export async function request(provider: string, url: URL | string, init: RequestInit, options: ProviderOptions): Promise<Response> {
  let response: Response;
  try { response = await (options.fetch ?? fetch)(url, { ...init, cache: "no-store", signal: options.signal }); }
  catch { throw new ProviderError(provider, 0, null, options.signal?.aborted ? "aborted" : "network_error"); }
  if (!response.ok && response.status !== 304) throw new ProviderError(provider, response.status, retryAfter(response, options.now?.()), response.status === 429 ? "rate_limited" : "provider_error");
  return response;
}
export function validDate(date: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new Error("Invalid local date");
  return date;
}
export function utcTimestamp(value: unknown): string | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const input = typeof value === "string" && !/(Z|[+-]\d{2}:?\d{2})$/.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const date = new Date(input);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
export const nonnegative = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
