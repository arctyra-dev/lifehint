import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WorkoutPrescriptionFields, WorkoutPrescriptionSummary, type WorkoutPrescriptionValue } from '../src/components/workout-prescription';

function fields(value: WorkoutPrescriptionValue = {}, labelPrefix = 'Øvelse 1') {
  const changes: WorkoutPrescriptionValue[] = [];
  const html = renderToStaticMarkup(createElement(WorkoutPrescriptionFields, { value, labelPrefix, onChange: next => changes.push(next) }));
  return { html, changes };
}

function summary(value: WorkoutPrescriptionValue) {
  return renderToStaticMarkup(createElement(WorkoutPrescriptionSummary, { value }));
}

describe('workout prescription presentation', () => {
  it('keeps all missing doses unselected without emitting defaults', () => {
    const { html, changes } = fields();
    expect(html.match(/role="slider"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Øvelse 1: Antall sett"');
    expect(html).toContain('aria-label="Øvelse 1: Repetisjoner"');
    expect(html).toContain('aria-label="Øvelse 1: Varighet"');
    expect(html).toContain('aria-checked="false"');
    expect(changes).toEqual([]);
    expect(summary({})).toBe('');
  });

  it('shows conditional dropset controls only after explicit enablement without inventing their values', () => {
    expect(fields().html).not.toContain('Trinn 1');
    const { html, changes } = fields({ dropset: { steps: [{}] } });
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('Trinn 1');
    expect(html).toContain('Vekt (kg)');
    expect(html).not.toContain('Reduksjon');
    expect(html).not.toContain('Fjern trinn 1');
    expect(html.match(/role="slider"/g)).toHaveLength(3);
    expect(html).toContain('Ikke valgt');
    expect(changes).toEqual([]);
  });

  it('keeps legacy dropsets readable without automatically converting or editing their old values', () => {
    const { html, changes } = fields({ dropset: { drops: 2, repetitions: 8, reductionPercent: 20 } });
    expect(html).toContain('Bruk egne trinn');
    expect(html).not.toContain('Øvelse 1, trinn 1:');
    expect(html).not.toContain('Øk antall dropp');
    expect(html).toContain('20 % reduksjon');
    expect(changes).toEqual([]);
    expect(summary({ dropset: {} })).toContain('Dropsett');
    expect(summary({ dropset: {} })).not.toMatch(/repetisjoner|reduksjon|dropp/);
  });

  it('summarizes ordered independent steps including repeated values and explicit missing quantities', () => {
    const value = { dropset: { steps: [{ weightKg: 20, repetitions: 8 }, { weightKg: 20, repetitions: 8 }, { repetitions: 6 }, { weightKg: 15 }, {}] } };
    const html = summary(value);
    expect(html).toContain('<ol');
    expect(html).toContain('Trinn 1: 20 kg · 8 repetisjoner');
    expect(html).toContain('Trinn 2: 20 kg · 8 repetisjoner');
    expect(html).toContain('Trinn 3: vekt ikke valgt · 6 repetisjoner');
    expect(html).toContain('Trinn 4: 15 kg · repetisjoner ikke valgt');
    expect(html).toContain('Trinn 5: vekt ikke valgt · repetisjoner ikke valgt');
    expect(fields(value).changes).toEqual([]);
  });

  it('uses Norwegian decimal weights and preserves deliberately selected zero kg', () => {
    const value = { dropset: { steps: [{ weightKg: 20.25, repetitions: 1 }, { weightKg: 0, repetitions: 8 }] } };
    const html = summary(value);
    expect(html).toContain('Trinn 1: 20,25 kg · 1 repetisjon');
    expect(html).toContain('Trinn 2: 0 kg · 8 repetisjoner');
    const controls = fields(value).html;
    expect(controls).toContain('20,25 kg');
    expect(controls).toContain('0 kg');
    expect(controls).toMatch(/type="number"[^>]*value="20\.25"/);
    expect(controls).toMatch(/type="number"[^>]*value="0"/);
    expect(controls).toContain('inputMode="decimal"');
    expect(controls).toContain('step="any"');
    expect(controls).toContain('min="0"');
    expect(controls).toContain('max="1000"');
    expect(controls).toContain('aria-label="Øvelse 1, trinn 2: Øk vekt (kg)"');
    expect(controls).toContain('Fjern trinn 1');
    expect(controls).toContain('Fjern trinn 2');
  });

  it('displays all entered weight precision without rounding the saved value', () => {
    const value = { dropset: { steps: [{ weightKg: 12.345 }] } };
    expect(summary(value)).toContain('12,345 kg');
    expect(fields(value).html).toContain('12,345 kg');
    expect(fields(value).html).toMatch(/type="number"[^>]*value="12\.345"/);
  });

  it('displays supplied scalar and dropset values separately as readable facts', () => {
    const html = summary({ sets: 3, repetitions: 12, durationSeconds: 90, dropset: { drops: 2, repetitions: 8, reductionPercent: 20 } });
    for (const fact of ['3 sett', '12 repetisjoner', '1 min 30 sek', 'Dropsett', '2 dropp', '8 repetisjoner per dropp', '20 % reduksjon']) expect(html).toContain(fact);
    expect(html).not.toContain('Ikke valgt');
    expect(fields({ sets: 3 }).html).toContain('aria-label="Øvelse 1: Fjern antall sett"');
  });

  it.each([
    [1, '1 sek'], [59, '59 sek'], [60, '1 min'], [61, '1 min 1 sek'], [120, '2 min'], [14400, '240 min'],
  ])('preserves exact duration %i seconds as %s', (durationSeconds, expected) => {
    expect(summary({ durationSeconds })).toContain(expected);
    expect(fields({ durationSeconds }).html).toContain(expected);
  });

  it('escapes an exercise label in accessible names and keeps instance IDs unique', () => {
    const { html } = fields({}, 'Øvelse <script> & "2"');
    expect(html).toContain('Øvelse &lt;script&gt; &amp; &quot;2&quot;: Varighet');
    expect(html).not.toContain('<script>');
    const combined = renderToStaticMarkup(createElement('div', null,
      createElement(WorkoutPrescriptionFields, { value: { dropset: { steps: [{}, {}] } }, onChange: () => {}, labelPrefix: 'Øvelse 1' }),
      createElement(WorkoutPrescriptionFields, { value: { dropset: { steps: [{}, {}] } }, onChange: () => {}, labelPrefix: 'Øvelse 2' }),
    ));
    const ids = [...combined.matchAll(/\sid="([^"]+)"/g)].map(match => match[1]);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('makes to-failure explicit without exposing a contradictory fixed repetition count', () => {
    const { html, changes } = fields({ repetitionMode: 'to_failure' });
    expect(html).toContain('Til utmattelse');
    expect(html).not.toContain('aria-label="Øvelse 1: Repetisjoner"');
    expect(changes).toEqual([]);
    expect(summary({ repetitionMode: 'to_failure' })).toContain('Til utmattelse');
  });

  it('hides session-wide sets/duration while preserving the controlled draft and disables all remaining controls', () => {
    const value: WorkoutPrescriptionValue = { sets: 3, durationSeconds: 61, dropset: { steps: [{ weightKg: 20 }] } };
    const changes: WorkoutPrescriptionValue[] = [];
    const html = renderToStaticMarkup(createElement(WorkoutPrescriptionFields, { value, labelPrefix: 'Øvelse 1', hideSets: true, hideDuration: true, disabled: true, onAmrap: () => {}, onChange: next => changes.push(next) }));
    expect(html).not.toContain('aria-label="Øvelse 1: Antall sett"');
    expect(html).not.toContain('aria-label="Øvelse 1: Varighet"');
    expect(html).not.toContain('AMRAP for hele økten');
    expect(html.match(/<button\b[^>]*>/g)?.every(button => button.includes('disabled=""'))).toBe(true);
    expect(html.match(/<input\b[^>]*type="number"[^>]*>/g)?.every(input => input.includes('disabled=""'))).toBe(true);
    expect(changes).toEqual([]);
    expect(value).toEqual({ sets: 3, durationSeconds: 61, dropset: { steps: [{ weightKg: 20 }] } });
  });
});
