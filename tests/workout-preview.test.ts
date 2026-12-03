import { describe, expect, it } from 'vitest';
import { buildWorkoutPreview } from '../src/domain/workout-preview';
import type { WorkoutExercise } from '../src/domain/workouts';

const exercise = (extra: Partial<WorkoutExercise> = {}): WorkoutExercise => ({ name: 'Syntetisk øvelse', description: '', ...extra });

describe('compact planned workout previews', () => {
  it('includes only the first four in exact display order, reports the total and leaves its source unchanged', () => {
    const exercises = Array.from({ length: 6 }, (_, index) => exercise({ name: `Øvelse ${index + 1}` }));
    const snapshot = structuredClone(exercises);
    expect(buildWorkoutPreview(exercises, [5, 2, 4, 0, 1, 3])).toEqual({ exerciseCount: 6, exercisePreview: [
      { name: 'Øvelse 6', details: '' }, { name: 'Øvelse 3', details: '' }, { name: 'Øvelse 5', details: '' }, { name: 'Øvelse 1', details: '' },
    ] });
    expect(exercises).toEqual(snapshot);
    expect(buildWorkoutPreview([], [])).toEqual({ exerciseCount: 0, exercisePreview: [] });
  });

  it('falls back to stored order for invalid or incomplete display orders', () => {
    const exercises = [exercise({ name: 'A' }), exercise({ name: 'B' })];
    for (const order of [undefined, [0], [1, 1], [1, 2], [1, -1], [1, 0.5]]) {
      expect(buildWorkoutPreview(exercises, order).exercisePreview.map(item => item.name)).toEqual(['A', 'B']);
    }
  });

  it('keeps older persisted name-only exercises readable when their optional description is absent', () => {
    const legacy = { name: 'Syntetisk eldre øvelse' } as WorkoutExercise;
    expect(buildWorkoutPreview([legacy])).toEqual({ exerciseCount: 1, exercisePreview: [{ name: 'Syntetisk eldre øvelse', details: '' }] });
  });

  it('shows supplied planned values in Norwegian and keeps unknown values absent and zero explicit', () => {
    expect(buildWorkoutPreview([
      exercise({ sets: 3, repetitions: 8, weightKg: 12.5, durationSeconds: 90 }),
      exercise({ weightKg: 0, repetitionMode: 'to_failure', durationSeconds: 60 }),
      exercise({ description: 'En privat syntetisk beskrivelse med 3 x 20 og 90 sekunder.' }),
      exercise({ durationSeconds: 30 }),
    ]).exercisePreview.map(item => item.details)).toEqual([
      '3 sett · 8 rep · 12,5 kg · 1 min 30 sek',
      'Til utmattelse · 0 kg · 1 min',
      '',
      '30 sek',
    ]);
  });

  it('keeps per-step and legacy dropset facts readable without inventing absent step values', () => {
    expect(buildWorkoutPreview([
      exercise({ dropset: { steps: [{ weightKg: 20, repetitions: 8 }, { weightKg: 12.5, repetitions: 6 }, { weightKg: 0 }, {}] } }),
      exercise({ dropset: { drops: 2, repetitions: 8, reductionPercent: 20 } }),
      exercise({ dropset: {} }),
    ]).exercisePreview.map(item => item.details)).toEqual([
      'Dropsett (4 trinn): 20 kg × 8 rep; 12,5 kg × 6 rep; 0 kg',
      'Dropsett: 2 dropp, 8 rep, 20 % reduksjon',
      'Dropsett',
    ]);
  });

  it('extracts only exact recognized source dose labels as literal text without interpreting their units', () => {
    const description = [
      'Fokus i kilden: Syntetisk fokus', 'Kroppsdel: Syntetisk område', 'Sett: 0', 'Repetisjoner fra: 7', 'Repetisjoner til: 9',
      'Varighet fra (minutter, kildeverdi): 1.30', 'Varighet til (minutter, kildeverdi): ukjent',
      'Lengde (meter, kildeverdi): 100', 'Droppsett (kildeverdi): Nei', 'Merknad: Privat syntetisk merknad',
    ].join('\r\n');
    const original = exercise({ description, exerciseId: '11111111-1111-4111-8111-111111111111', guidanceUrl: 'https://example.invalid/private' });
    expect(buildWorkoutPreview([original]).exercisePreview).toEqual([{ name: 'Syntetisk øvelse', details: 'Kilde: Sett: 0 · Repetisjoner fra: 7 · Repetisjoner til: 9 · Varighet fra (minutter, kildeverdi): 1.30 · Varighet til (minutter, kildeverdi): ukjent · Lengde (meter, kildeverdi): 100 · Droppsett (kildeverdi): Nei' }]);
    expect(original.description).toBe(description);
    expect(buildWorkoutPreview([exercise({ description: 'Dropsett (kildeverdi): Ja', sets: 3 })]).exercisePreview[0].details).toBe('3 sett · Kilde: Dropsett (kildeverdi): Ja');
  });

  it('bounds every preview string and excludes arbitrary prose, links and identifiers from recognized source fields', () => {
    const preview = buildWorkoutPreview([exercise({
      name: 'N'.repeat(200),
      description: `Merknad: private-note\nSett: https://example.invalid/private\nRepetisjoner fra: 11111111-1111-4111-8111-111111111111\nVarighet fra (minutter, kildeverdi): ${'1'.repeat(2000)}`,
      dropset: { steps: Array.from({ length: 10 }, () => ({ weightKg: 1000.1234567890123, repetitions: 200 })) },
      exerciseId: '11111111-1111-4111-8111-111111111111', guidanceUrl: 'https://example.invalid/private',
    })]).exercisePreview[0];
    expect(preview.name.length).toBeLessThanOrEqual(160);
    expect(preview.details.length).toBeLessThanOrEqual(320);
    expect(JSON.stringify(preview)).not.toMatch(/https:|private-note|private|11111111-1111|exerciseId|guidanceUrl|description/);
    expect(Object.keys(preview)).toEqual(['name', 'details']);
  });
});
