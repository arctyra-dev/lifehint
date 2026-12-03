import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkoutNumberSlider } from '../src/components/workout-number-slider';

describe('optional workout numeric slider', () => {
  it('starts with a compact range and offers an explicit expansion without selecting a quantity', () => {
    const changes: (number | undefined)[] = [];
    const html = renderToStaticMarkup(createElement(WorkoutNumberSlider, { label: 'Repetisjoner', labelPrefix: 'Øvelse 1', min: 1, max: 200, initialMax: 30, onChange: next => changes.push(next) }));
    expect(html).toContain('aria-valuemax="30"');
    expect(html).toContain('Utvid område til 60');
    expect(html).toContain('aria-valuetext="Ikke valgt"');
    expect(changes).toEqual([]);
  });
  it('fits an incoming high value into a larger range without offering an unsafe shrink', () => {
    const changes: (number | undefined)[] = [];
    const html = renderToStaticMarkup(createElement(WorkoutNumberSlider, { label: 'Repetisjoner', labelPrefix: 'Øvelse 1', value: 61, min: 1, max: 200, initialMax: 30, onChange: next => changes.push(next) }));
    expect(html).toContain('aria-valuemax="120"');
    expect(html).toContain('aria-valuenow="61"');
    expect(html).not.toContain('Mindre område');
    expect(changes).toEqual([]);
  });
  it('names an unknown value and its bounds without saving the displayed minimum', () => {
    const changes: (number | undefined)[] = [];
    const html = renderToStaticMarkup(createElement(WorkoutNumberSlider, { label: 'Antall sett', labelPrefix: 'Øvelse 1', min: 1, max: 30, onChange: value => changes.push(value) }));
    expect(html).toContain('role="slider"');
    expect(html).toContain('aria-label="Øvelse 1: Antall sett"');
    expect(html).toContain('aria-valuetext="Ikke valgt"');
    expect(html).toContain('aria-valuemin="1"');
    expect(html).toContain('aria-valuemax="30"');
    expect(html).toContain('data-selected="false"');
    expect(changes).toEqual([]);
  });

  it('keeps exact selected values even when they are off the interaction step', () => {
    const html = renderToStaticMarkup(createElement(WorkoutNumberSlider, { label: 'Varighet', labelPrefix: 'Øvelse 2', value: 61, min: 1, max: 14400, step: 15, format: seconds => `${seconds} sek`, onChange: () => {} }));
    expect(html).toContain('aria-valuenow="61"');
    expect(html).toContain('aria-valuetext="61 sek"');
    expect(html).toContain('data-selected="true"');
    expect(html).toContain('Øvelse 2: Fjern varighet');
  });

  it('keeps explicitly selected zero distinct from unknown and disables Radix plus clear during a save', () => {
    const html = renderToStaticMarkup(createElement(WorkoutNumberSlider, { label: 'Pause', labelPrefix: 'Økt', value: 0, min: 0, max: 3600, disabled: true, onChange: () => {} }));
    expect(html).toContain('aria-valuetext="0"');
    expect(html).toContain('data-disabled=""');
    expect(html).toContain('data-selected="true"');
    expect(html.match(/<button\b[^>]*>/g)?.every(button => button.includes('disabled=""'))).toBe(true);
  });
});
