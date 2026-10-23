import { z } from "zod";
import type { Metric, SourceRef } from "../contracts";
import { emptySync, nonnegative, ProviderError, request, utcTimestamp, validDate, type NormalizedSyncResult, type ProviderOptions } from "./types";

const BASE = "https://personal.connectapi.garmin.com";
const recordSchema = z.record(z.string(), z.unknown());
const object = (data: unknown) => recordSchema.parse(data);
const source = (externalId: string, now: string): SourceRef => ({ provider: "garmin", externalId, importedAt: now, knownAt: now });
export interface GarminToken { accessToken: string; expiresAt: string }
export async function testGarminKey(apiKey: string, options: ProviderOptions = {}): Promise<GarminToken> {
  const response = await request("garmin", `${BASE}/personalapitoken-service/personal-api/personal-api-key/token`, { method: "POST", headers: { Authorization: `ApiKey ${apiKey.trim()}`, Accept: "*/*" } }, options);
  // Garmin's official client receives a bare JWT, not an OAuth JSON envelope.
  // Read exp only for lifetime metadata; identity/authorization never comes from these claims.
  const token = (await response.text()).trim();
  try {
    const parts=token.split('.');
    if(parts.length!==3||parts.some(part=>!part||!/^[A-Za-z0-9_-]+$/.test(part)))throw new Error('Malformed JWT');
    const payload=z.object({exp:z.number().int().positive()}).parse(JSON.parse(Buffer.from(parts[1],'base64url').toString('utf8')));
    const expires=payload.exp*1000;
    if(expires<=(options.now?.()??new Date()).getTime())throw new Error('Expired JWT');
    return {accessToken:token,expiresAt:new Date(expires).toISOString()};
  } catch {
    // JSON/parser errors can embed the credential; return only fixed safe metadata.
    throw new ProviderError('garmin',response.status,null,'invalid_token_response');
  }
}
async function get(token: string, path: string, options: ProviderOptions) {
  const response = await request("garmin", `${BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } }, options);
  return response.status === 204 ? null : await response.json() as unknown;
}
function metric(result: NormalizedSyncResult, code: string, label: string, value: unknown, unit: string, date: string, ref: SourceRef) {
  const normalized = nonnegative(value);
  result.metrics.push({ code, label, value: normalized, unit, date, source: ref, quality: normalized === null ? "missing_or_invalid" : "observed" });
}
/** Endpoint field names and units from Garmin Connect Personal API OpenAPI 1.0.0. */
export async function fetchGarminDay(token: string, date: string, options: ProviderOptions = {}): Promise<NormalizedSyncResult> {
  validDate(date);
  const result = emptySync(); const now = (options.now?.() ?? new Date()).toISOString();
  const endpoints = [
    ["summary", `/usersummary-service/usersummary/daily?calendarDate=${date}`],
    ["sleep", `/sleep-service/sleep/dailySleep?date=${date}`],
    ["hrv", `/hrv-service/hrv/${date}`],
    ["weight", `/weight-service/weight/range/${date}/${date}?includeAll=true`],
    ["heart_rate", `/wellness-service/wellness/dailyHeartRate?date=${date}`],
  ] as const;
  for (const [kind, path] of endpoints) {
    let payload: unknown;
    try { payload = await get(token, path, options); }
    catch (error) {
      if (error instanceof ProviderError && error.status === 404) { result.warnings.push(`${kind}: unavailable`); continue; }
      throw error;
    }
    if (payload === null) { result.warnings.push(`${kind}: unavailable`); continue; }
    const externalId = `${kind}:${date}`; const ref = source(externalId, now);
    result.rawRecords.push({ kind, externalId, payload, localDate: date });
    if (kind === "weight") {
      // Range responses include neighboring weights/averages for graph context.
      // Only the requested day's actual measurements are observations.
      const summaries=z.array(recordSchema).parse(object(payload).dailyWeightSummaries??[]);
      const measurements=summaries.flatMap(summary=>z.array(recordSchema).parse(summary.allWeightMetrics??(summary.latestWeight?[summary.latestWeight]:[])));
      for (const item of measurements) {
        const localDate = validDate(z.string().parse(item.calendarDate));
        if(localDate!==date){result.warnings.push("weight: date_mismatch; raw response retained without normalized observations");continue;}
        const at = utcTimestamp(item.timestampGMT);
        if (!at) { result.warnings.push("weight: missing measurement timestamp"); continue; }
        metric(result, "weight", "Vekt", item.weight, "kg", localDate, source(`weight:${at}`, now));
        result.rawRecords.push({ kind: "weight_measurement", externalId: `weight:${at}`, payload: item, localDate, observedAt: at });
      }
      continue;
    }
    const data = object(payload);
    const dataDate = typeof data.calendarDate === "string" ? validDate(data.calendarDate) : date;
    if (dataDate !== date) throw new ProviderError("garmin", 200, null, "date_mismatch");
    if (kind === "summary") {
      const fields: [string, string, string, keyof typeof data][] = [
        ["steps", "Skritt", "steps", "totalSteps"], ["stress", "Stress", "score", "averageStressLevel"],
        ["body_battery_morning", "Body Battery ved oppvåkning", "score", "bodyBatteryAtWakeTime"],
        ["body_battery_current", "Siste Body Battery", "score", "bodyBatteryMostRecentValue"],
        ["body_battery_charged", "Body Battery ladet", "score", "bodyBatteryChargedValue"],
      ];
      fields.forEach(([code, label, unit, field]) => metric(result, code, label, data[field], unit, date, ref));
      if (nonnegative(data.restingHeartRate) !== null) metric(result, "resting_hr", "Hvilepuls", data.restingHeartRate, "bpm", date, ref);
    } else if (kind === "sleep") {
      const scores = data.sleepScores ? object(data.sleepScores) : {};
      const overall = scores.overall ? object(scores.overall) : {};
      result.sleepSessions.push({ id: `garmin:${String(data.id ?? externalId)}`, nightDate: dataDate, startAt: utcTimestamp(data.sleepStartTimestampGMT), endAt: utcTimestamp(data.sleepEndTimestampGMT), durationSeconds: nonnegative(data.sleepTimeSeconds), score: nonnegative(overall.value), deepSeconds: nonnegative(data.deepSleepSeconds), lightSeconds: nonnegative(data.lightSleepSeconds), remSeconds: nonnegative(data.remSleepSeconds), awakeSeconds: nonnegative(data.awakeSleepSeconds), source: ref });
      metric(result, "sleep_duration", "Søvnlengde", data.sleepTimeSeconds, "s", date, ref);
      metric(result, "sleep_score", "Søvnscore", overall.value, "score", date, ref);
    } else if (kind === "hrv") {
      const summary = data.hrvSummary ? object(data.hrvSummary) : {};
      const raw = result.rawRecords[result.rawRecords.length - 1];
      let actualDate: string;
      try { actualDate = validDate(z.string().parse(summary.calendarDate)); }
      catch {
        raw.externalId = `hrv:unresolved:${date}`; raw.localDate = undefined;
        result.warnings.push("hrv: missing_or_invalid_calendar_date; raw response retained without normalized observations"); continue;
      }
      raw.externalId = `hrv:${actualDate}`; raw.localDate = actualDate;
      if (actualDate !== date) { result.warnings.push("hrv: date_mismatch; raw response retained at actual source date without normalized observations"); continue; }
      const actualSource = source(raw.externalId, now);
      metric(result, "hrv_overnight", "HRV gjennom natten", summary.lastNightAvg, "ms", actualDate, actualSource);
      metric(result, "hrv_7day", "HRV sju dagers snitt", summary.weeklyAvg, "ms", actualDate, actualSource);
    } else if (!result.metrics.some((m: Metric) => m.code === "resting_hr")) metric(result, "resting_hr", "Hvilepuls", data.restingHeartRate, "bpm", date, ref);
  }
  return result;
}
export interface GarminActivityWindow { startDate: string; endDate: string; start?: number; limit?: number }
export async function fetchGarminActivities(token: string, window: GarminActivityWindow, options: ProviderOptions = {}): Promise<NormalizedSyncResult> {
  validDate(window.startDate); validDate(window.endDate);
  const start = window.start ?? 0; const limit = window.limit ?? 99;
  if (!Number.isInteger(start) || start < 0 || !Number.isInteger(limit) || limit < 1 || limit > 99 || window.startDate > window.endDate) throw new Error("Invalid activity window");
  const query = new URLSearchParams({ startDate: window.startDate, endDate: window.endDate, start: String(start), limit: String(limit), excludeChildren: "true", sortOrder: "asc" });
  const payload = await get(token, `/activitylist-service/activities/search/activities?${query}`, options);
  const items = z.array(recordSchema).parse(payload ?? []); const result = emptySync(); const now = (options.now?.() ?? new Date()).toISOString();
  for (const item of items) {
    const id = z.union([z.string(), z.number()]).parse(item.activityId).toString();
    const externalId = `activity:${id}`;
    const startAt = utcTimestamp(item.startTimeGMT); const duration = nonnegative(item.duration);
    result.rawRecords.push({ kind: "activity", externalId, payload: item, observedAt: startAt ?? undefined, localDate: typeof item.startTimeLocal === "string" ? item.startTimeLocal.slice(0, 10) : undefined });
    if (!startAt || duration === null) { result.warnings.push(`activity:${id}: missing time or duration`); continue; }
    const type = item.activityType ? object(item.activityType) : {};
    result.activities.push({ id: `garmin:${id}`, name: typeof item.activityName === "string" ? item.activityName : "Aktivitet", type: typeof type.typeKey === "string" ? type.typeKey : "unknown", startAt, durationSeconds: duration, distanceMeters: nonnegative(item.distance), averageHeartRate: nonnegative(item.averageHR), source: source(externalId, now) });
  }
  if (items.length === limit) result.cursor = { start: start + limit };
  return result;
}
