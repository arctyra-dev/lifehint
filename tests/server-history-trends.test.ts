import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: "" }));
vi.mock("../src/server/auth", () => ({ requireSession: async () => ({ user: { id: session.userId }, profile: { timeZone: "Europe/Oslo" } }) }));
import { getDb } from "../src/server/db";
import { getHistory } from "../src/server/repository";
import { handleApi } from "../src/server/api";
import { assertTestDatabase } from "../scripts/local";

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) assertTestDatabase(testUrl);
const owner = crypto.randomUUID(), other = crypto.randomUUID(), date = "2026-10-20";

describe.skipIf(!testUrl)("lightweight history trends", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    session.userId = owner;
    const db = getDb();
    for (const user of [owner, other]) {
      await db`insert into auth.users(id,aud,role,email) values(${user},'authenticated','authenticated',${user + '@synthetic.test'})`;
      await db`insert into public.profiles(user_id,is_demo) values(${user},true)`;
    }
    await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values
      (${owner},${date},'hrv_overnight',51,'ms','{"provider":"garmin"}','garmin','synthetic-night','Europe/Oslo'),
      (${owner},${date},'hrv_overnight',42,'ms','{"provider":"sheet"}','sheet','synthetic-night','Europe/Oslo'),
      (${owner},${date},'hrv_7day',47,'ms',${db.json({ provider: "garmin", externalId: `hrv:${date}` })},'garmin',${`hrv:${date}`},'Europe/Oslo'),
      (${other},${date},'hrv_overnight',99,'ms','{"provider":"garmin"}','garmin','synthetic-other','Europe/Oslo')`;
    const externalId = `hrv:${date}`;
    for (const [user, lower, upper] of [[owner, 37, 54], [other, 96, 101]] as const) {
      const hrvSummary = { calendarDate: date, weeklyAvg: 47, status: "BALANCED", baseline: { balancedLow: lower, balancedUpper: upper } };
      await db`insert into public.raw_records(user_id,source_provider,external_id,data)
        values(${user},'garmin',${externalId},${db.json({ kind: "hrv", localDate: date, payload: { hrvSummary, syntheticPrivateMarker: true } })})`;
    }
    await db`insert into public.sleep_sessions(user_id,night_date,duration_seconds,score,source,source_provider,external_id,local_time_zone)
      values(${owner},${date},28800,82,'{"provider":"garmin"}','garmin','synthetic-sleep','Europe/Oslo')`;
    await db`insert into public.daily_entries(user_id,date,kind,energy,note,source)
      values(${owner},${date},'day',3,'Syntetisk merknad skal ikke sendes til diagrammet','{"provider":"manual"}')`;
  });
  afterAll(async () => { await getDb()`delete from auth.users where id in (${owner},${other})`; await getDb().end(); });

  it("returns only chart readings for the owner, filters source before canonical selection, and preserves gaps", async () => {
    const response = await handleApi(new Request(`https://localhost:3008/api/history?view=trends&from=${date}&to=2026-10-21`), ["history"]);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const text = await response.text();
    expect(text).not.toContain("Syntetisk merknad");
    expect(text).not.toContain("syntheticPrivateMarker");
    const { data } = JSON.parse(text);
    expect(data.days.map((day: { date: string; kind: string }) => [day.date, day.kind])).toEqual([
      [date, "day"], [date, "night"], ["2026-10-21", "day"], ["2026-10-21", "night"],
    ]);
    expect(data.days[0]).toMatchObject({ entry: null, weather: null, metrics: [{ code: "journal_energy", value: 3, unit: "av 5" }] });
    expect(data.days[1].metrics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "hrv_overnight", value: 51 }),
      expect.objectContaining({ code: "hrv_7day", value: 47 }),
      expect.objectContaining({ code: "sleep_duration", value: 28800 }),
    ]));
    expect(data.days[1].garminHrv).toEqual({ status: "BALANCED", baseline: { lower: 37, upper: 54 } });
    expect(data.days[0]).not.toHaveProperty("garminHrv");
    expect(data.days[3]).not.toHaveProperty("garminHrv");
    expect(data.days[2].metrics).toEqual([]);
    const [, night] = await getHistory(owner, date, date, undefined, { source: "sheet" });
    expect(night.metrics).toMatchObject([{ code: "hrv_overnight", value: 42, source: { provider: "sheet" } }]);
    expect(night.sleep).toBeNull();
    expect(night).not.toHaveProperty("garminHrv");
  });

  it("rejects an excessive range and honors an already aborted request", async () => {
    await expect(getHistory(owner, "2024-10-20", date, undefined, { source: null })).rejects.toMatchObject({ code: "INVALID_RANGE" });
    const controller = new AbortController();
    controller.abort();
    await expect(getHistory(owner, date, date, controller.signal, { source: null })).rejects.toMatchObject({ name: "AbortError" });
  });
});
