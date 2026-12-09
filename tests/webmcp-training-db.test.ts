import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { assertTestDatabase } from "../scripts/local";
import { trainingAgentTools } from "../src/contracts/agent-training-tools";
import { readTrainingAgentTool, writeTrainingAgentTool } from "../src/server/agent-training-tools";
import { getDb, withUser } from "../src/server/db";

vi.mock("server-only", () => ({}));

const testDatabase = process.env.LIFEHINT_TEST_DATABASE_URL;
if (testDatabase) assertTestDatabase(testDatabase);
const owner = crypto.randomUUID();
const other = crypto.randomUUID();
const request = () => crypto.randomUUID();
const date = "2026-10-25";

it("publishes closed input schemas for every training tool", () => {
  for (const tool of Object.values(trainingAgentTools)) {
    expect(z.toJSONSchema(tool.schema)).toMatchObject({ type: "object", additionalProperties: false });
  }
  expect(trainingAgentTools.update_workout.schema.safeParse({
    workoutId: request(), requestId: request(), expectedRevision: 1, name: "Syntetisk navn", exercises: [],
  }).success).toBe(false);
});

describe.skipIf(!testDatabase)("WebMCP training tools in isolated LifeHint database", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testDatabase;
    const db = getDb();
    for (const id of [owner, other]) {
      await db`insert into auth.users (id,aud,role,email) values (${id},'authenticated','authenticated',${id + "@synthetic.test"})`;
      await db`insert into public.profiles (user_id,is_demo) values (${id},true)`;
    }
  });

  afterAll(async () => {
    const db = getDb();
    await db`delete from auth.users where id in (${owner},${other})`;
    await db.end();
  });

  const write = (name: keyof typeof trainingAgentTools, input: unknown, userId = owner) =>
    withUser(userId, tx => writeTrainingAgentTool(tx, userId, name, input));
  const read = (name: keyof typeof trainingAgentTools, input: unknown, userId = owner) =>
    readTrainingAgentTool(userId, name, input);

  it("keeps training changes within the owner and preserves the original exercise order data when renaming", async () => {
    const group = await write("create_training_program", { name: "Syntetisk oppsett", requestId: request() });
    const { programId } = group.data as { programId: string };
    const input = {
      name: "Syntetisk økt", programId, requestId: request(),
      exercises: [{ name: "Syntetisk øvelse A" }, { name: "Syntetisk øvelse B" }],
    };
    const workout = await write("create_workout", input);
    expect(await write("create_workout", input)).toEqual(workout);
    expect(await read("list_training_programs", {}, other)).toMatchObject({ programs: [] });
    const { workoutId, revision } = workout.data as { workoutId: string; revision: number };
    await expect(read("get_workout", { workoutId }, other)).rejects.toMatchObject({ status: 404 });
    const reordered = await write("set_workout_exercise_order", {
      workoutId, expectedRevision: revision, exerciseOrder: [1, 0], requestId: request(),
    });
    const rename = {
      workoutId, expectedRevision: (reordered.data as { revision: number }).revision, name: "Syntetisk nytt navn", requestId: request(),
    };
    await expect(write("update_workout", rename, other)).rejects.toMatchObject({ status: 404 });
    await write("update_workout", rename);
    await expect(write("update_workout", { ...rename, requestId: request() })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    expect(await read("get_workout", { workoutId })).toMatchObject({ template: {
      name: rename.name, exerciseOrder: [1, 0], exercises: input.exercises,
    } });
    expect(await read("list_workouts", { programId, limit: 1 })).toMatchObject({ workouts: [{ id: workoutId }], nextOffset: null });
  });

  it("preserves workout execution values when editing its note and reveals only owned Garmin links", async () => {
    const db = getDb();
    const [activity] = await db`insert into public.activities (user_id,start_at,name,type,duration_seconds,source,source_provider,external_id,local_time_zone)
      values (${owner},'2026-10-25T10:00:00Z','Syntetisk Garmin','strength_training',600,'{"provider":"garmin"}','garmin',${request()},'Europe/Oslo') returning id`;
    const workout = await write("create_workout", {
      name: "Syntetisk gjennomføring", exercises: [{ name: "Syntetisk vektøvelse" }], requestId: request(),
    });
    const { workoutId, versionId } = workout.data as { workoutId: string; versionId: string };
    const link = { activityId: activity.id, templateId: workoutId, expectedRevision: 0, requestId: request() };
    await expect(write("link_activity_to_workout", link, other)).rejects.toMatchObject({ status: 404 });
    await write("link_activity_to_workout", link);
    expect(await read("list_garmin_activities", { from: date, to: date }, other)).toMatchObject({ activities: [] });
    expect(await read("list_garmin_activities", { from: date, to: date })).toMatchObject({ activities: [
      { activityId: activity.id, workoutId, versionId, linkRevision: 1 },
    ] });
    const execution = await write("create_workout_execution", {
      workoutId, versionId, activityId: activity.id, observedAt: "2026-10-25T10:00:00Z", timeZone: "Europe/Oslo",
      notes: "", exercises: [{ exerciseIndex: 0, weightKg: 7 }], requestId: request(),
    });
    const { executionId, revision } = execution.data as unknown as { executionId: string; revision: number };
    const notes = "Syntetisk merknad";
    await write("update_workout_execution", { executionId, expectedRevision: revision, notes, requestId: request() });
    expect(await read("get_workout_execution", { executionId })).toMatchObject({ execution: {
      notes, exercises: [{ exerciseIndex: 0, weightKg: 7 }], activityId: activity.id,
    } });
  });
  it("edits template versions and actual sets independently while enforcing ownership", async () => {
    const created = await write("create_workout", {
      name: "Syntetisk versjonsøkt", exercises: [{ name: "Syntetisk knebøy", sets: 2, weightKg: 10 }], requestId: request(),
    });
    const { workoutId, versionId, revision } = created.data as { workoutId: string; versionId: string; revision: number };
    const registered = await write("create_workout_execution", {
      workoutId, versionId, activityId: null, observedAt: "2026-10-25T10:00:00Z", timeZone: "Europe/Oslo",
      notes: "", exercises: [{ exerciseIndex: 0, sets: 2, weightKg: 10 }], requestId: request(),
    });
    const change = { workoutId, name: "Syntetisk versjonsøkt", exercises: [{ name: "Syntetisk knebøy", sets: 3, weightKg: 12 }], expectedRevision: revision, requestId: request() };
    const updated = await write("create_workout_version", change);
    expect(await write("create_workout_version", change)).toEqual(updated);
    const newVersionId = (updated.data as { versionId: string }).versionId;
    expect(newVersionId).not.toBe(versionId);
    expect(await read("list_workout_versions", { workoutId })).toMatchObject({ versions: [{ id: newVersionId }, { id: versionId }] });
    const comparison = { workoutId, fromVersionId: versionId, toVersionId: newVersionId };
    expect(await read("compare_workout_versions", comparison)).toMatchObject({ changed: { exercises: true, name: false } });
    await expect(read("compare_workout_versions", comparison, other)).rejects.toMatchObject({ status: 404 });
    await expect(write("create_workout_version", { ...change, requestId: request() })).rejects.toMatchObject({ code: "REVISION_CONFLICT" });
    const current = updated.data as { revision: number };
    await write("create_workout_version", { ...change, name: "Syntetisk tredje versjon", expectedRevision: current.revision, requestId: request() });
    expect(await write("create_workout_version", change)).toEqual(updated);
    const execution = registered.data as unknown as { executionId: string; revision: number };
    await write("update_workout_execution", { executionId: execution.executionId, expectedRevision: execution.revision, requestId: request(), exercises: [{ exerciseIndex: 0, sets: 4, weightKg: 15 }] });
    expect(await read("get_workout_execution", { executionId: execution.executionId })).toMatchObject({ execution: { versionId, exercises: [{ exerciseIndex: 0, sets: 4, weightKg: 15 }] } });
  });

});
