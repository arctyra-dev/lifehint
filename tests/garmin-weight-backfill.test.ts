import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { backfillGarminWeightTx } from "../scripts/backfill-garmin-weight";
import { assertPrivateImportDatabase } from "../scripts/import-private";
import { getDb } from "../src/server/db";

vi.mock("server-only", () => ({}));
const url = process.env.LIFEHINT_TEST_DATABASE_URL;
if (url) assertPrivateImportDatabase(url, "test");
const owner = crypto.randomUUID();
const other = crypto.randomUUID();
const email = `${owner}@synthetic.test`;
const date = "2026-10-20";
const importedAt = "2026-10-21T12:00:00Z";
const rows = [
  { userId: owner, hour: "06", value: 73_450, rawWeight: 73_450, unit: "kg", linked: true },
  { userId: owner, hour: "07", value: 74_000, rawWeight: 74_100, unit: "kg", linked: true },
  { userId: owner, hour: "08", value: 73_600, rawWeight: 73_600, unit: "kg", linked: false },
  { userId: owner, hour: "09", value: 73.5, rawWeight: 73.5, unit: "kg", linked: true },
  { userId: owner, hour: "10", value: 73_700, rawWeight: 73_700, unit: "g", linked: true },
  { userId: other, hour: "11", value: 73_800, rawWeight: 73_800, unit: "kg", linked: true },
];

describe.skipIf(!url)("Garmin weight correction", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = url;
    const db = getDb();
    await db`insert into auth.users(id,aud,role,email) values
      (${owner},'authenticated','authenticated',${email}),(${other},'authenticated','authenticated',${other + "@synthetic.test"})`;
    await db`insert into public.profiles(user_id,is_demo) values(${owner},false),(${other},false)`;
    for (const { userId, hour, value, rawWeight, unit, linked } of rows) {
      const observedAt = `${date}T${hour}:00:00.000Z`;
      const externalId = `weight:${observedAt}`;
      const [raw] = await db`insert into public.raw_records(user_id,source_provider,external_id,observed_at,data)
        values(${userId},'garmin',${externalId},${observedAt},
          ${db.json({ kind: "weight_measurement", localDate: date, payload: { weight: rawWeight, timestampGMT: observedAt, calendarDate: date } })})
        returning id`;
      const [metric] = await db`insert into public.daily_metrics(user_id,date,code,label,value,unit,source,source_provider,
        external_id,observed_at,local_time_zone,imported_at,known_at)
        values(${userId},${date},'weight','Vekt',${value},${unit},${db.json({ provider: "garmin", externalId })},
          'garmin',${externalId},${observedAt},'Europe/Oslo',${importedAt},${importedAt}) returning id`;
      if (linked) await db`insert into public.provenance(user_id,raw_record_id,target_table,target_id,data)
        values(${userId},${raw.id},'daily_metrics',${metric.id},${db.json({ provider: "garmin", externalId })})`;
    }
  });

  afterAll(async () => {
    const db = getDb();
    const jobs = await db`select message_id from private.jobs where user_id=${owner}`;
    for (const job of jobs) if (job.message_id) await db`select pgmq.delete('lifehint_jobs'::text,${job.message_id}::bigint)`;
    await db`delete from auth.users where id in (${owner},${other})`;
    await db.end();
  });

  it("corrects only exactly source-matched gram values, preserves provenance and records a source revision once", async () => {
    const db = getDb();
    const measures = () => db`select id,user_id,value,unit,observed_at,imported_at,known_at from public.daily_metrics
      where user_id in (${owner},${other}) order by observed_at`;
    const provenance = () => db`select * from public.provenance where user_id in (${owner},${other}) order by id`;
    const rawRecords = () => db`select id,observed_at,data from public.raw_records where user_id in (${owner},${other}) order by observed_at`;
    const before = await measures();
    const beforeProvenance = await provenance();
    const beforeRaw = await rawRecords();
    const apply = (flag: boolean) => db.begin(tx => backfillGarminWeightTx(tx, email, flag));

    expect(await apply(false)).toEqual({ apply: false, matched: 1, corrected: 0 });
    expect(await measures()).toEqual(before);
    expect(await apply(true)).toEqual({ apply: true, matched: 1, corrected: 1 });
    expect(await apply(true)).toEqual({ apply: true, matched: 0, corrected: 0 });
    const after = await measures();
    expect(after[0]).toEqual({ ...before[0], value: 73.45, known_at: expect.any(Date) });
    expect(after[0].known_at.getTime()).toBeGreaterThan(before[0].known_at.getTime());
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(await provenance()).toEqual(beforeProvenance);
    expect(await rawRecords()).toEqual(beforeRaw);
    expect(await db`select before_record->'value' as before,after_record->'value' as after from public.source_revisions
      where user_id=${owner} and record_table='daily_metrics' and record_id=${after[0].id}`).toEqual([{ before: 73_450, after: 73.45 }]);
    expect(await db`select id from private.jobs where user_id=${owner} and kind='insights' and payload->>'date'=${date}`).toHaveLength(1);
  });
});
