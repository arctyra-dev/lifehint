import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const session = vi.hoisted(() => ({ userId: "", denied: false }));
vi.mock("../src/server/auth", () => ({ requireSession: async () => { if (session.denied) throw new HttpError(401, "UNAUTHENTICATED", "Logg inn."); return { user: { id: session.userId }, profile: { timeZone: "Europe/Oslo" } }; } }));
import { HttpError } from "../src/server/validation";
import { getDb } from "../src/server/db";
import { getDay, getDayContext } from "../src/server/repository";
import { handleApi } from "../src/server/api";
import { assertTestDatabase } from "../scripts/local";

const testUrl = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testUrl) assertTestDatabase(testUrl);
const owner = crypto.randomUUID(), other = crypto.randomUUID(), date = "2026-10-20";
describe.skipIf(!testUrl)("owner-scoped daily context", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testUrl;
    const db = getDb();
    for (const user of [owner, other]) {
      await db`insert into auth.users(id,aud,role,email) values(${user},'authenticated','authenticated',${user+'@synthetic.test'})`;
      await db`insert into public.profiles(user_id,is_demo) values(${user},true)`;
      await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone) values(${user},${date},'resting_hr',${user===owner?55:80},'bpm','{"provider":"demo"}','demo','synthetic-context','Europe/Oslo')`;
    }
    await db`insert into public.insight_snapshots(user_id,date,version,input_version,data) values(${owner},${date},1,'synthetic',${db.json({ title: "Syntetisk observasjon", text: "Uavhengig syntetisk tekst", category: "observation", metrics: [], sourceRefs: [], coverage: 1, inputs: { synthetic: true }, contextInputs: { synthetic: true } })})`;
  });
  afterAll(async () => { await getDb()`delete from auth.users where id in (${owner},${other})`; await getDb().end(); });
  it("returns canonical daily measurements and the saved observation without worker or calculation payloads", async () => {
    const context = await getDayContext(owner, date);
    expect(context.metrics).toMatchObject([{ code: "resting_hr", value: 55, source: { provider: "demo" } }]);
    expect(context.insight).toMatchObject({ title: "Syntetisk observasjon", version: 1, date });
    expect(context.insight).not.toHaveProperty("inputs"); expect(context.insight).not.toHaveProperty("contextInputs");
    expect(context).not.toHaveProperty("jobs"); expect(context.connections).toEqual([]);
    const isolated = await getDayContext(other, date);
    expect(isolated.insight).toBeNull(); expect(isolated.metrics.map(metric => metric.value)).toEqual([80]);
  });
  it("authenticates and validates dates before exposing private context without caching", async () => {
    const read = (value = date) => handleApi(new Request(`https://localhost:3008/api/day-context?date=${value}`), ["day-context"]);
    session.denied = true; expect((await read()).status).toBe(401);
    session.denied = false; session.userId = owner;
    expect((await read("2026-02-30")).status).toBe(400); expect((await read("2999-01-01")).status).toBe(400);
    const response = await read(); expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toContain("no-store");
    expect((await response.json()).data.insight.title).toBe("Syntetisk observasjon");
  });
  it("pairs the rolling HRV reading with only the owner's matching Garmin summary", async () => {
    const hrvDate = "2026-10-21", externalId = `hrv:${hrvDate}`;
    const db = getDb();
    for (const userId of [owner, other]) {
      await db`insert into public.daily_metrics(user_id,date,code,value,unit,source,source_provider,external_id,local_time_zone)
        values(${userId},${hrvDate},'hrv_7day',57,'ms',${db.json({ provider: "garmin", externalId })},'garmin',${externalId},'Europe/Oslo')`;
    }
    await db`insert into public.raw_records(user_id,source_provider,external_id,data) values
      (${owner},'garmin',${externalId},${db.json({ kind: "hrv", localDate: hrvDate, payload: { hrvSummary: {
        calendarDate: hrvDate, weeklyAvg: 57, status: "LOW", baseline: { balancedLow: 62, balancedUpper: 83 },
      } } })})`;
    expect((await getDay(owner, hrvDate, "day")).garminHrv).toEqual({ status: "LOW", baseline: { lower: 62, upper: 83 } });
    expect((await getDay(other, hrvDate, "day")).garminHrv).toBeNull();
    expect((await getDay(owner, hrvDate, "night")).garminHrv).toBeUndefined();
  });
});
