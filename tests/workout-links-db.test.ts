import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { assertTestDatabase } from "../scripts/local";
import { getDb } from "../src/server/db";
import { archiveWorkoutTemplate, createWorkoutTemplate, getWorkoutTemplate } from "../src/server/workouts";
import { exportAccount } from "../src/server/account";

const target = process.env.LIFEHINT_TEST_DATABASE_URL;
if (target) assertTestDatabase(target);
const owner = crypto.randomUUID(), other = crypto.randomUUID();

beforeAll(async () => {
  if (!target) return;
  process.env.DATABASE_URL = target;
  const db = getDb();
  for (const id of [owner, other]) {
    await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id + '@synthetic.test'})`;
    await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;
  }
});
afterAll(async () => {
  if (!target) return;
  const db = getDb();
  await db`delete from auth.users where id in (${owner},${other})`;
  await db.end();
});

describe.skipIf(!target)("personal workout links in isolated LifeHint DB", () => {
  it("persists exact links through receipts, detail, export and immutable archive snapshots for their owner", async () => {
    const guidanceUrl = "https://example.test/Synthetic%2Fguide?step=two%20words#Part%2f2";
    const exercises = [{ name: "Syntetisk lenkeøvelse", description: "Egen beskrivelse", guidanceUrl, repetitions: 8 }];
    const input = { name: "Syntetisk lenkeøkt", exercises, requestId: crypto.randomUUID() };
    const created = await createWorkoutTemplate(owner, input);
    expect(created.exercises).toEqual(exercises);
    expect(await createWorkoutTemplate(owner, input)).toEqual(created);
    expect((await getWorkoutTemplate(owner, created.id)).template.exercises).toEqual(exercises);
    await expect(getWorkoutTemplate(other, created.id)).rejects.toMatchObject({ status: 404 });
    const exported = (await exportAccount(owner)).workout_templates as { id: string; exercises: unknown[] }[];
    expect(exported.find(row => row.id === created.id)?.exercises).toEqual(exercises);
    const othersExport = (await exportAccount(other)).workout_templates as unknown[];
    expect(othersExport).toEqual([]);
    await expect(createWorkoutTemplate(owner, { ...input, exercises: [{ ...exercises[0], guidanceUrl: "https://example.test/different" }] })).rejects.toMatchObject({ status: 409 });

    const db = getDb();
    await expect(db`update public.workout_templates set exercises='[{"name":"Syntetisk endret","description":"","guidanceUrl":"https://example.test/different"}]' where user_id=${owner} and id=${created.id}`).rejects.toMatchObject({ code: "42501" });
    await archiveWorkoutTemplate(owner, created.id, { archived: true, expectedRevision: 1, requestId: crypto.randomUUID() });
    const revisions = await db`select before_record,after_record from public.source_revisions where user_id=${owner} and record_table='workout_templates' and record_id=${created.id}`;
    expect(revisions).toHaveLength(1);
    expect(revisions[0].before_record.exercises).toEqual(exercises);
    expect(revisions[0].after_record.exercises).toEqual(exercises);
  });

  it("preserves legacy JSON and receipt fingerprints without adding a missing link", async () => {
    const input = { name: "Syntetisk eldre økt", exercises: [{ name: "Syntetisk øvelse", description: "Uendret fritekst" }], requestId: crypto.randomUUID() };
    const created = await createWorkoutTemplate(owner, input);
    expect(created.exercises).toEqual(input.exercises);
    expect(created.exercises[0]).not.toHaveProperty("guidanceUrl");
    const db = getDb();
    const [receipt] = await db`select result from private.request_receipts where user_id=${owner} and request_id=${input.requestId}`;
    expect(receipt.result.fingerprint).toBe(createHash("sha256").update(JSON.stringify(input)).digest("hex"));
    expect(await createWorkoutTemplate(owner, input)).toEqual(created);
  });
});
