import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { backfillGarminMeasurementsTx } from "../scripts/backfill-garmin-measurements";
import { assertPrivateImportDatabase } from "../scripts/import-private";
import { getDb } from "../src/server/db";
import { getDay } from "../src/server/repository";

vi.mock("server-only", () => ({}));
const url = process.env.LIFEHINT_TEST_DATABASE_URL;
if (url) assertPrivateImportDatabase(url, "test");
const owner = crypto.randomUUID();
const other = crypto.randomUUID();
const email = `${owner}@synthetic.test`;
const date = "2026-10-20";

describe.skipIf(!url)("Garmin historical measurements", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const db = getDb();
    await db`insert into auth.users(id,aud,role,email) values
      (${owner},'authenticated','authenticated',${email}),(${other},'authenticated','authenticated',${other + "@synthetic.test"})`;
    await db`insert into public.profiles(user_id,is_demo) values(${owner},false),(${other},false)`;
    for (const userId of [owner, other]) {
      await db`insert into public.raw_records (user_id,source_provider,external_id,imported_at,data)
        values(${userId},'garmin',${"summary:" + date},'2026-10-21T12:00:00Z',
          ${db.json({ kind: "summary", localDate: date, timeZone: "Europe/Oslo", payload: { calendarDate: date, bodyBatteryDuringSleep: 31 } })})`;
    }
    const previous = "2026-10-19";
    const descriptors = [{ index: 0, key: "timestamp" }, { index: 1, key: "heartrate" }];
    const nightSources = [
      { kind: "sleep", localDate: date, payload: { calendarDate: date, sleepStartTimestampGMT: `${previous}T21:00:00Z`, sleepEndTimestampGMT: `${date}T05:00:00Z`, sleepScores: { restlessness: { qualifierKey: "FAIR" } } } },
      { kind: "heart_rate", localDate: previous, payload: { calendarDate: previous, heartRateValueDescriptors: descriptors, heartRateValues: [[`${previous}T22:30:00Z`, 54]] } },
      { kind: "heart_rate", localDate: date, payload: { calendarDate: date, heartRateValueDescriptors: descriptors, heartRateValues: [[`${date}T01:00:00Z`, 60], [`${date}T09:00:00Z`, 90]] } },
    ];
    for (const source of nightSources) {
      await db`insert into public.raw_records (user_id,source_provider,external_id,imported_at,data)
        values(${owner},'garmin',${source.kind + ':' + source.localDate},'2026-10-21T12:00:00Z',
          ${db.json({ ...source, timeZone: "Europe/Oslo" })})`;
    }
    await db`insert into public.sleep_sessions (user_id,night_date,source,source_provider,external_id,local_time_zone)
      values(${owner},${date},${db.json({ provider: "garmin" })},'garmin',${"sleep:" + date},'Europe/Oslo')`;
  });

  afterAll(async () => {
    const db = getDb();
    const jobs = await db`select message_id from private.jobs where user_id=${owner}`;
    for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
    await db`delete from auth.users where id in (${owner},${other})`;
    await db.end();
  });

  it("adds only the chosen owner's missing measures, links original raw data and is safe to repeat", async () => {
    const db = getDb();
    const replay = (apply: boolean) => db.begin(tx => backfillGarminMeasurementsTx(tx, email, apply));
    const ownerRaw = () => db`select id,external_id,data,known_at,imported_at from public.raw_records where user_id=${owner} order by id`;
    const original = await ownerRaw();
    const primary = original.find(row => row.external_id === "summary:" + date)!;
    expect(await replay(false)).toMatchObject({ inserted: 0, availability: { body_battery_overnight_charged: 1 } });
    expect(await db`select id from public.daily_metrics where user_id=${owner}`).toHaveLength(0);
    expect(await replay(true)).toMatchObject({ inserted: 4 });
    expect(await replay(true)).toMatchObject({ inserted: 0 });
    const [metric] = await db`select id,value,known_at,imported_at,local_time_zone from public.daily_metrics
      where user_id=${owner} and date=${date} and code='body_battery_overnight_charged'`;
    expect(metric).toMatchObject({ value: 31, imported_at: primary.imported_at, local_time_zone: "Europe/Oslo" });
    expect(metric.known_at.getTime()).toBeGreaterThan(metric.imported_at.getTime());
    expect(await db`select raw_record_id from public.provenance where user_id=${owner} and target_id=${metric.id}`).toEqual([{ raw_record_id: primary.id }]);
    const [pulse] = await db`select id,value from public.daily_metrics
      where user_id=${owner} and date=${date} and code='heart_rate_overnight_average'`;
    expect(pulse.value).toBe(57);
    expect(await db`select data->>'externalId' as source from public.provenance where user_id=${owner} and target_id=${pulse.id} order by source`).toEqual([
      { source: "heart_rate:2026-10-19" }, { source: "heart_rate:2026-10-20" }, { source: "sleep:2026-10-20" },
    ]);
    expect(await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'=${date}`).toHaveLength(1);
    expect(await db`select id from public.daily_metrics where user_id=${other}`).toHaveLength(0);
    expect(await ownerRaw()).toEqual(original);
    expect((await getDay(owner, date, "night")).sleep).toMatchObject({ restlessness: "FAIR", timeZone: "Europe/Oslo" });
    expect((await getDay(other, date, "night")).sleep).toBeNull();
  });
});
