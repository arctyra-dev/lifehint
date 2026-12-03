import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkoutFormatFields, WorkoutFormatSummary } from '../src/components/workout-format-fields';
import type { WorkoutFormat } from '../src/domain/workouts';

function render(value?: WorkoutFormat, disabled = false) {
  const changes: (WorkoutFormat | undefined)[] = [];
  return { html: renderToStaticMarkup(createElement(WorkoutFormatFields, { value, disabled, onChange: next => changes.push(next) })), changes };
}
function summary(value?: WorkoutFormat) { return renderToStaticMarkup(createElement(WorkoutFormatSummary, { value })); }

describe('session-wide workout format', () => {
  it('offers ordinary, AMRAP and intervals without saving a default format or dose', () => {
    const { html, changes } = render();
    for (const label of ['Vanlig økt', 'AMRAP', 'Intervaller']) expect(html).toContain(label);
    expect(html).not.toContain('role="slider"');
    expect(changes).toEqual([]);
    expect(summary()).toBe('');
  });
  it('shows one optional AMRAP time frame for the whole list', () => {
    const { html, changes } = render({ type: 'amrap' });
    expect(html).toContain('aria-label="Økt: Tidsramme"');
    expect(html).toContain('aria-valuetext="Ikke valgt"');
    expect(html.match(/role="slider"/g)).toHaveLength(1);
    expect(changes).toEqual([]);
    expect(summary({ type: 'amrap' })).toContain('Tidsramme ikke valgt');
    expect(summary({ type: 'amrap', durationSeconds: 61 })).toContain('1 min 1 sek');
  });
  it('keeps interval work/rest/rounds optional and distinguishes explicit zero rest', () => {
    const { html, changes } = render({ type: 'intervals' });
    for (const label of ['Arbeidstid', 'Pause', 'Runder']) expect(html).toContain(`aria-label="Økt: ${label}"`);
    expect(changes).toEqual([]);
    const missing = summary({ type: 'intervals' });
    for (const label of ['Arbeidstid ikke valgt', 'Pause ikke valgt', 'Runder ikke valgt']) expect(missing).toContain(label);
    const chosen = summary({ type: 'intervals', workSeconds: 30, restSeconds: 0, rounds: 3 });
    for (const fact of ['Arbeidstid: 30 sek', 'Pause: 0 sek', 'Runder: 3']) expect(chosen).toContain(fact);
    expect(chosen).not.toContain('ikke valgt');
  });
  it('disables every format choice and numeric control while pending', () => {
    const html = render({ type: 'intervals', restSeconds: 0 }, true).html;
    expect(html.match(/<button\b[^>]*>/g)?.every(button => button.includes('disabled=""'))).toBe(true);
    expect(html).toContain('data-disabled=""');
  });
});
