import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import type { Exercise } from '../src/domain/exercises';
import { ExerciseGuide } from '../src/components/exercise-guide';

// Independent synthetic generic exercise, not a provider or personal record.
const exercise: Exercise = {
  id: '00000000-0000-4000-8000-000000000005', name: 'Syntetisk trekk', aliases: [], language: 'en',
  description: '<script>unsafe()</script>', instructions: ['Syntetisk steg én', 'Syntetisk steg to'], tips: ['Syntetisk tips'],
  category: 'strength', equipment: 'cable', primaryMuscles: ['synthetic_muscle'], secondaryMuscles: [],
  bodyPart: 'back', forceType: 'pull', mechanic: 'compound', difficulty: 'beginner', goals: ['strength'],
  tags: ['knee_safe'], met: 6, variationGroup: null, isUnilateral: false, isBodyweight: false, media: [],
  source: 'community', sourceId: null,
  credit: { label: 'LifeHint-fellesskapet', url: '/training/exercises', licenseName: 'Delt i LifeHint', licenseUrl: '/training/exercises' },
};

describe('exercise guides', () => {
  it('renders ordered execution guidance, separate source metadata and visible credit without executing markup', () => {
    const html = renderToStaticMarkup(createElement(ExerciseGuide, {exercise}));
    expect(html).toContain('Syntetisk steg én'); expect(html).toContain('<ol');
    expect(html).toContain('LifeHint-fellesskapet'); expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
  it('does not present vendor safety labels or MET as health advice or measured energy', () => {
    const html = renderToStaticMarkup(createElement(ExerciseGuide, {exercise}));
    expect(html).not.toContain('knee_safe'); expect(html).not.toContain('kcal');
    expect(html).not.toContain('MET'); expect(html).toContain('Styrke');
  });
});
