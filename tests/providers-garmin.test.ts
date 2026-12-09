import { describe, expect, it } from "vitest";
import { fetchGarminActivities, fetchGarminDay, garminAdditionalMetrics, garminOvernightPulse, testGarminKey } from "../src/integrations/garmin";
import { ProviderError, type RawRecord } from "../src/integrations/types";

// Independently synthetic data; no personal provider responses.
const now = () => new Date("2026-10-23T10:00:00Z");
describe("Garmin Personal API", () => {
  it("maps documented units and keeps overnight HRV and Body Battery meanings separate", async () => {
    const fetcher: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname.includes("usersummary/daily")) return Response.json({ calendarDate: "2026-10-22", totalSteps: 0, averageStressLevel: -1, bodyBatteryAtWakeTime: 72, bodyBatteryMostRecentValue: 34, bodyBatteryChargedValue: 51 });
      if (url.pathname.includes("dailySleep")) return Response.json({ id: 123, calendarDate: "2026-10-22", sleepTimeSeconds: 29000, sleepStartTimestampGMT: "2026-10-21T21:00:00", sleepEndTimestampGMT: "2026-10-22T05:30:00", sleepScores: { overall: { value: 81 } } });
      if (url.pathname.includes("hrv")) return Response.json({ hrvSummary: { calendarDate: "2026-10-22", lastNightAvg: 44, weeklyAvg: 49 } });
      if (url.pathname.includes("weight")) return Response.json({ dailyWeightSummaries: [{ summaryDate: "2026-10-22", allWeightMetrics: [{ calendarDate: "2026-10-22", weight: 71.5, timestampGMT: "2026-10-22T06:00:00Z" }] }] });
      return new Response(null, { status: 204 });
    };
    const result = await fetchGarminDay("synthetic-token", "2026-10-22", { fetch: fetcher, now });
    expect(result.metrics.find((m) => m.code === "steps")?.value).toBe(0);
    expect(result.metrics.find((m) => m.code === "stress")?.value).toBeNull();
    expect(result.metrics.find((m) => m.code === "hrv_overnight")?.value).toBe(44);
    expect(result.metrics.find((m) => m.code === "body_battery_morning")?.value).toBe(72);
    expect(result.metrics.find((m) => m.code === "body_battery_current")?.value).toBe(34);
    expect(result.metrics.find((m) => m.code === "weight")?.value).toBe(71.5);
    expect(result.sleepSessions[0]).toMatchObject({ nightDate: "2026-10-22", startAt: "2026-10-21T21:00:00.000Z", durationSeconds: 29000, score: 81 });
    expect(result.rawRecords.map((r) => r.externalId)).toContain("summary:2026-10-22");
  });
  it("extracts additional day and night measurements from the documented daily payloads", async () => {
    const date = "2026-10-22";
    const result = await fetchGarminDay("synthetic", date, { now, fetch: async input => {
      const path = new URL(String(input)).pathname;
      if (path.includes("usersummary/daily")) return Response.json({
        calendarDate: date, averageStressLevel: 23, bodyBatteryChargedValue: 73, bodyBatteryDuringSleep: 65,
      });
      if (path.includes("dailySleep")) return Response.json({
        calendarDate: date, avgSleepStress: 0, avgHeartRate: 56.5, sleepScores: { restlessness: { value: 88 } },
      });
      if (path.includes("dailyHeartRate")) return Response.json({
        calendarDate: { localDate: date },
        startTimestampGMT: { date: "2026-10-22T00:00:00Z" },
        heartRateValueDescriptors: [{ index: 1, key: "timestamp" }, { index: 0, key: "heartrate" }],
        heartRateValues: [
          [100, Date.parse("2026-10-21T23:58:00Z")],
          [64, Date.parse("2026-10-22T06:00:00Z")],
          [80, Date.parse("2026-10-22T06:02:00Z")],
          [80, Date.parse("2026-10-22T06:02:00Z")],
          [0, Date.parse("2026-10-22T06:04:00Z")],
          [-1, Date.parse("2026-10-22T06:06:00Z")],
          [null, Date.parse("2026-10-22T06:08:00Z")],
          [100, "invalid"],
        ],
      });
      return new Response(null, { status: 204 });
    } });
    const metrics = Object.fromEntries(result.metrics.map(metric => [metric.code, metric]));
    expect(metrics.body_battery_overnight_charged).toMatchObject({ value: 65, unit: "score", source: { provider: "garmin", externalId: `summary:${date}` } });
    expect(metrics.body_battery_charged.value).toBe(73);
    expect(metrics.stress.value).toBe(23);
    expect(metrics.stress_overnight).toMatchObject({ value: 0, unit: "score" });
    expect(metrics.heart_rate_overnight_average).toMatchObject({ value: 56.5, unit: "bpm" });
    expect(metrics.sleep_restlessness_score).toMatchObject({ value: 88, unit: "score" });
    expect(metrics.heart_rate_daily_average).toMatchObject({ date, value: 72, unit: "bpm", quality: "calculated", source: { externalId: `heart_rate:${date}` } });
    expect(metrics.hrv_daily_average).toBeUndefined();
    expect(result.rawRecords.flatMap(raw => garminAdditionalMetrics(raw, now().toISOString()))).toHaveLength(5);
  });
  it("excludes unrelated dates, unknown sample columns and unavailable values when replaying stored Garmin rows", () => {
    const date = "2026-10-22";
    const replay = (kind: string, payload: unknown) => garminAdditionalMetrics({
      kind, localDate: date, externalId: `${kind}:${date}`, payload,
    }, now().toISOString());
    expect(replay("summary", { calendarDate: "2026-10-21", bodyBatteryDuringSleep: 25 })).toEqual([]);
    expect(replay("summary", { calendarDate: date, bodyBatteryChargedValue: 25 })).toEqual([]);
    expect(replay("sleep", { calendarDate: date, avgSleepStress: -1, avgHeartRate: 0, sleepScores: { restlessness: { value: 80, qualifierKey: "INVALID" } } })).toEqual([]);
    expect(replay("heart_rate", {
      calendarDate: { localDate: "2026-10-21" },
      heartRateValues: [[Date.parse("2026-10-21T17:00:00Z"), 72]],
      heartRateValueDescriptors: [{ index: 0, key: "timestamp" }, { index: 1, key: "heartrate" }],
    })).toEqual([]);
    expect(replay("heart_rate", { calendarDate: { localDate: date }, heartRateValues: [[1792648800000, 64]] })).toEqual([]);
  });
  it("calculates sleep pulse from both dated charts, using the elapsed sleep boundaries once per sample", () => {
    const sleepDate = "2026-10-22";
    const sleep: RawRecord = {
      kind: "sleep", localDate: sleepDate, externalId: `sleep:${sleepDate}`,
      payload: { calendarDate: sleepDate, sleepStartTimestampGMT: "2026-10-21T22:00:00Z", sleepEndTimestampGMT: "2026-10-22T05:00:00Z" },
    };
    const chart = (date: string, values: [string, number][]): RawRecord => ({
      kind: "heart_rate", localDate: date, externalId: `heart_rate:${date}`, payload: {
        calendarDate: { localDate: date },
        heartRateValueDescriptors: [{ index: 0, key: "timestamp" }, { index: 1, key: "heartrate" }],
        heartRateValues: values.map(([time, pulse]) => [Date.parse(time), pulse]),
      },
    });
    const previous = chart("2026-10-21", [
      ["2026-10-21T21:59:00Z", 90], ["2026-10-21T22:00:00Z", 50], ["2026-10-22T00:00:00Z", 59],
    ]);
    const sameDay = chart(sleepDate, [
      ["2026-10-22T00:00:00Z", 55], ["2026-10-22T04:00:00Z", 60], ["2026-10-22T05:00:00Z", 80],
    ]);
    const unrelated = chart("2026-10-23", [["2026-10-22T02:00:00Z", 100]]);
    expect(garminOvernightPulse(sleep, [sameDay, unrelated, previous], now().toISOString())).toMatchObject({
      code: "heart_rate_overnight_average", value: 55, date: sleepDate, quality: "calculated",
      source: { externalId: sleep.externalId }, rawDependencies: [previous.externalId, sameDay.externalId],
    });
    expect(garminOvernightPulse(sleep, [sameDay], now().toISOString())).toMatchObject({
      value: 57.5, rawDependencies: [sameDay.externalId],
    });
    expect(garminOvernightPulse(sleep, [unrelated, { ...previous, externalId: "unverified" }], now().toISOString())).toBeNull();
    expect(garminOvernightPulse({ ...sleep, payload: { ...sleep.payload as object, avgHeartRate: 54 } }, [previous, sameDay], now().toISOString())).toBeNull();
    expect(garminOvernightPulse({ ...sleep, payload: { ...sleep.payload as object, sleepEndTimestampGMT: null } }, [previous, sameDay], now().toISOString())).toBeNull();
  });
  it("uses range-weight measurements and excludes adjacent values and averages when the requested day is empty", async () => {
    let weightPath = "";
    const result = await fetchGarminDay("synthetic", "2026-10-22", { now, fetch: async input => {
      const url = new URL(String(input));
      if (!url.pathname.includes("weight-service")) return new Response(null, { status: 204 });
      weightPath = `${url.pathname}${url.search}`;
      return Response.json({ dailyWeightSummaries: [], totalAverage: { weight: 68 }, previousDateWeight: { calendarDate: "2026-10-21", weight: 67, timestampGMT: "2026-10-21T06:00:00Z" }, nextDateWeight: { calendarDate: "2026-10-23", weight: 69, timestampGMT: "2026-10-23T06:00:00Z" } });
    } });
    expect(weightPath).toBe("/weight-service/weight/range/2026-10-22/2026-10-22?includeAll=true");
    expect(result.metrics).toEqual([]);
    expect(result.rawRecords).toHaveLength(1);
  });
  it("converts Garmin's integer gram encoding before persistence and preserves the raw weight", async () => {
    const date = "2026-10-22";
    const measurements = [
      { calendarDate: date, weight: 73_450, timestampGMT: `${date}T07:00:00Z` },
      { calendarDate: date, weight: 73.5, timestampGMT: `${date}T08:00:00Z` },
      { calendarDate: date, weight: 73_450.5, timestampGMT: `${date}T09:00:00Z` },
    ];
    const result = await fetchGarminDay("synthetic", date, { now, fetch: async input =>
      String(input).includes("weight-service")
        ? Response.json({ dailyWeightSummaries: [{ allWeightMetrics: measurements }] })
        : new Response(null, { status: 204 }) });
    expect(result.metrics.map(({ code, value, unit, quality }) => ({ code, value, unit, quality }))).toEqual([
      { code: "weight", value: 73.45, unit: "kg", quality: "observed" },
      { code: "weight", value: 73.5, unit: "kg", quality: "observed" },
      { code: "weight", value: null, unit: "kg", quality: "missing_or_invalid" },
    ]);
    expect(result.rawRecords.filter(raw => raw.kind === "weight_measurement").map(raw => raw.payload)).toEqual(measurements);
  });
  it("surfaces throttling for the worker to retry without repeating charged requests", async () => {
    let attempts = 0;
    const fetcher: typeof fetch = async () => { attempts++; return new Response(null, { status: 429, headers: { "Retry-After": "120" } }); };
    await expect(testGarminKey("synthetic-key", { fetch: fetcher, now })).rejects.toMatchObject({ status: 429, retryAfterSeconds: 120 });
    expect(attempts).toBe(1);
  });
  it("distinguishes missing endpoint data from authentication errors", async () => {
    const missing = await fetchGarminDay("synthetic", "2026-10-22", { fetch: async () => new Response(null, { status: 204 }), now });
    expect(missing.metrics).toEqual([]);
    expect(missing.warnings.length).toBeGreaterThan(0);
    await expect(fetchGarminDay("synthetic", "2026-10-22", { fetch: async () => new Response(null, { status: 401 }), now })).rejects.toBeInstanceOf(ProviderError);
  });
  it("retains mismatched nested HRV source date without moving observations onto requested day", async () => {
    const result = await fetchGarminDay("synthetic", "2026-10-23", { now, fetch: async (input) => String(input).includes("hrv-service") ? Response.json({ hrvSummary: { calendarDate: "2026-10-22", lastNightAvg: 44, weeklyAvg: 49 } }) : new Response(null, { status: 204 }) });
    expect(result.metrics).toEqual([]);
    expect(result.rawRecords).toContainEqual(expect.objectContaining({ kind: "hrv", externalId: "hrv:2026-10-22", localDate: "2026-10-22", payload: { hrvSummary: { calendarDate: "2026-10-22", lastNightAvg: 44, weeklyAvg: 49 } } }));
    expect(result.warnings.join(" ")).toContain("date_mismatch");
  });
  it("keeps missing/invalid nested HRV dates unresolved rather than assigning the requested date", async () => {
    for (const calendarDate of [undefined, "2026-02-30"]) {
      const result = await fetchGarminDay("synthetic", "2026-10-23", { now, fetch: async (input) => String(input).includes("hrv-service") ? Response.json({ hrvSummary: { calendarDate, lastNightAvg: 44 } }) : new Response(null, { status: 204 }) });
      expect(result.metrics).toEqual([]);
      expect(result.rawRecords[0]).toMatchObject({ externalId: "hrv:unresolved:2026-10-23", payload: { hrvSummary: { lastNightAvg: 44 } } });
      expect(result.rawRecords[0].localDate).toBeUndefined();
      expect(result.warnings.join(" ")).toContain("missing_or_invalid_calendar_date");
    }
  });
  it("preserves absolute activity time and returns a bounded pagination cursor", async () => {
    const result = await fetchGarminActivities("synthetic", { startDate: "2026-10-01", endDate: "2026-10-22", limit: 1 }, { fetch: async (input) => {
      expect(new URL(String(input)).searchParams.get("excludeChildren")).toBe("true");
      return Response.json([{ activityId: 9, activityName: "Syntetisk tur", startTimeGMT: "2026-10-22 08:00:00", duration: 1800, distance: 2200, activityType: { typeKey: "walking" } }]);
    }, now });
    expect(result.activities[0]).toMatchObject({ id: "garmin:9", startAt: "2026-10-22T08:00:00.000Z", durationSeconds: 1800, distanceMeters: 2200 });
    expect(result.cursor).toEqual({ start: 1 });
  });
  it("exchanges a Personal key using ApiKey authorization", async () => {
    const token=`eyJhbGciOiJub25lIn0.${Buffer.from(JSON.stringify({exp:1792836000})).toString('base64url')}.synthetic-signature`;
    const result = await testGarminKey("synthetic-key", { fetch: async (input, init) => {
      expect(String(input)).toBe("https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token");
      expect(new Headers(init?.headers).get("Authorization")).toBe("ApiKey synthetic-key");
      expect(new Headers(init?.headers).get("Accept")).toBe("*/*");
      return new Response(`\n${token}\n`,{headers:{'Content-Type':'text/plain'}});
    }, now });
    expect(result).toMatchObject({ accessToken: token, expiresAt: new Date(1792836000*1000).toISOString() });
  });
  it('rejects malformed or expired token responses without guessing validity or exposing the token',async()=>{
    for(const payload of [{}, {exp:1}]){
      const token=`e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.synthetic-signature`;
      await expect(testGarminKey('synthetic-key',{now,fetch:async()=>new Response(token)})).rejects.toMatchObject({provider:'garmin',status:200,code:'invalid_token_response'});
    }
  });
});
