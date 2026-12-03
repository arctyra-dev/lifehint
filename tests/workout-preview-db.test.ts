import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { assertTestDatabase } from '../scripts/local';
import { getDb } from '../src/server/db';
import { archiveWorkoutTemplate, createWorkoutTemplate, listWorkoutTemplates, setWorkoutExerciseOrder } from '../src/server/workouts';
import { createWorkoutVersion } from '../src/server/workout-versions';

const target = process.env.LIFEHINT_TEST_DATABASE_URL;
if (target) assertTestDatabase(target);
const owner = crypto.randomUUID(), other = crypto.randomUUID(), request = () => crypto.randomUUID();

beforeAll(async () => {
  if (!target) return;
  assertTestDatabase(target);
  process.env.DATABASE_URL = target;
  const db = getDb();
  for (const id of [owner, other]) {
    await db`insert into auth.users(id,aud,role,email) values(${id},'authenticated','authenticated',${id + '@synthetic.test'})`;
    await db`insert into public.profiles(user_id,is_demo) values(${id},true)`;
  }
});
afterAll(async () => {
  if (!target) return;
  assertTestDatabase(target);
  const db = getDb();
  await db`delete from auth.users where id in (${owner},${other})`;
  await db.end();
});

describe.skipIf(!target)('workout list previews in the isolated LifeHint database', () => {
  it('projects first four exercises from the current version in its display order without returning private exercise content', async () => {
    const initial = await createWorkoutTemplate(owner, { name: 'Syntetisk original', exercises: [{ name: 'Original øvelse', description: 'Original privat beskrivelse' }], requestId: request() });
    const current = await createWorkoutVersion(owner, initial.id, {
      name: 'Syntetisk gjeldende',
      exercises: Array.from({ length: 6 }, (_, index) => ({ name: `Syntetisk øvelse ${index + 1}`, description: 'Privat syntetisk beskrivelse', guidanceUrl: 'https://example.invalid/private-guide', ...(index === 5 ? { sets: 3, repetitions: 8, weightKg: 0 } : {}) })),
      expectedRevision: initial.revision, requestId: request(),
    });
    const ordered = await setWorkoutExerciseOrder(owner, initial.id, { exerciseOrder: [5, 2, 4, 0, 1, 3], expectedRevision: current.revision, requestId: request() });
    await createWorkoutTemplate(other, { name: 'Syntetisk annen eier', exercises: [{ name: 'Skjult øvelse', description: '' }], requestId: request() });
    const list = await listWorkoutTemplates(owner);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: 'Syntetisk gjeldende', versionId: ordered.versionId, versionNumber: 3, exerciseCount: 6, exercisePreview: [
      { name: 'Syntetisk øvelse 6', details: '3 sett · 8 rep · 0 kg' },
      { name: 'Syntetisk øvelse 3', details: '' },
      { name: 'Syntetisk øvelse 5', details: '' },
      { name: 'Syntetisk øvelse 1', details: '' },
    ] });
    expect(list[0]).not.toHaveProperty('exercises');
    expect(JSON.stringify(list)).not.toMatch(/Privat syntetisk|private-guide|guidanceUrl|description|exerciseId|Original øvelse|Skjult øvelse/);
    const [original] = await getDb()`select exercises from public.workout_templates where id=${initial.id} and user_id=${owner}`;
    expect(original.exercises).toEqual([{ name: 'Original øvelse', description: 'Original privat beskrivelse' }]);
  });

  it('retains source labels in archived list previews without changing the imported text or assigning numeric doses', async () => {
    const description = 'Fokus i kilden: Syntetisk fokus\nSett: 0\nRepetisjoner fra: 7\nRepetisjoner til: 9\nVarighet fra (minutter, kildeverdi): 1.30\nMerknad: Syntetisk privat merknad';
    const template = await createWorkoutTemplate(owner, { name: 'Syntetisk kildeøkt', exercises: [{ name: 'Syntetisk kildeøvelse', description }], requestId: request() });
    await archiveWorkoutTemplate(owner, template.id, { archived: true, expectedRevision: template.revision, requestId: request() });
    const preview = (await listWorkoutTemplates(owner)).find(item => item.id === template.id);
    expect(preview).toMatchObject({ archived: true, exerciseCount: 1, exercisePreview: [{ name: 'Syntetisk kildeøvelse', details: 'Kilde: Sett: 0 · Repetisjoner fra: 7 · Repetisjoner til: 9 · Varighet fra (minutter, kildeverdi): 1.30' }] });
    expect(preview?.exercisePreview?.[0]).not.toHaveProperty('sets');
    const [stored] = await getDb()`select exercises from public.workout_versions where id=${template.versionId} and user_id=${owner}`;
    expect(stored.exercises).toEqual([{ name: 'Syntetisk kildeøvelse', description }]);
  });

  it('lists older stored name-only exercises without rewriting their missing fields', async () => {
    const db = getDb();
    const [legacy] = await db`insert into public.workout_templates(user_id,name,exercises) values(${owner},'Syntetisk eldre økt','[{"name":"Syntetisk eldre øvelse"}]') returning id`;
    expect((await listWorkoutTemplates(owner)).find(item => item.id === legacy.id)).toMatchObject({ exerciseCount: 1, exercisePreview: [{ name: 'Syntetisk eldre øvelse', details: '' }] });
    const [stored] = await db`select exercises from public.workout_templates where user_id=${owner} and id=${legacy.id}`;
    expect(stored.exercises).toEqual([{ name: 'Syntetisk eldre øvelse' }]);
  });
});
