"use client";

import type { WorkoutFormat } from '@/domain/workouts';
import { Button } from '@/components/ui/button';
import { FieldDescription } from '@/components/ui/field';
import { WorkoutNumberSlider } from './workout-number-slider';

function timeLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60), remainder = seconds % 60;
  return minutes > 0 ? `${minutes} min${remainder > 0 ? ` ${remainder} sek` : ''}` : `${seconds} sek`;
}

export function WorkoutFormatFields({ value, onChange, disabled = false }: { value: WorkoutFormat | undefined; onChange: (value: WorkoutFormat) => void; disabled?: boolean }) {
  function update(key: string, nextValue: number | undefined) {
    if (!value || value.type === 'standard') return;
    const next = { ...value };
    if (nextValue === undefined) delete (next as Record<string, unknown>)[key];
    else (next as Record<string, unknown>)[key] = nextValue;
    onChange(next);
  }
  return <fieldset disabled={disabled} className="grid min-w-0 gap-4 rounded-lg border p-4"><legend className="px-1 text-sm font-medium">Øktform</legend>
    <div className="flex min-w-0 flex-wrap gap-2" role="group" aria-label="Velg øktform">{([{ type: 'standard', label: 'Vanlig økt' }, { type: 'amrap', label: 'AMRAP' }, { type: 'intervals', label: 'Intervaller' }] as const).map(choice => <Button key={choice.type} type="button" variant={(value?.type ?? 'standard') === choice.type ? 'secondary' : 'outline'} aria-pressed={(value?.type ?? 'standard') === choice.type} disabled={disabled} onClick={() => { if ((value?.type ?? 'standard') !== choice.type) onChange({ type: choice.type }); }}>{choice.label}</Button>)}</div>
    {(!value || value.type === 'standard') && <FieldDescription>Velg eget opplegg for hver øvelse.</FieldDescription>}
    {value?.type === 'amrap' && <><FieldDescription>Gjenta hele øvelseslisten i rekkefølge innenfor tidsrammen.</FieldDescription><WorkoutNumberSlider label="Tidsramme" labelPrefix="Økt" value={value.durationSeconds} onChange={next => update('durationSeconds', next)} min={Math.min(60, value.durationSeconds ?? 60)} max={14400} initialMax={1800} step={60} format={timeLabel} disabled={disabled}/></>}
    {value?.type === 'intervals' && <><FieldDescription>Arbeidstid og pause gjelder hver øvelse. Gjenta hele listen for hver runde.</FieldDescription><WorkoutNumberSlider label="Arbeidstid" labelPrefix="Økt" value={value.workSeconds} onChange={next => update('workSeconds', next)} min={Math.min(5, value.workSeconds ?? 5)} max={3600} initialMax={120} step={5} format={timeLabel} disabled={disabled}/><WorkoutNumberSlider label="Pause" labelPrefix="Økt" value={value.restSeconds} onChange={next => update('restSeconds', next)} min={0} max={3600} initialMax={120} step={5} format={timeLabel} disabled={disabled}/><WorkoutNumberSlider label="Runder" labelPrefix="Økt" value={value.rounds} onChange={next => update('rounds', next)} min={1} max={99} initialMax={10} disabled={disabled}/></>}
  </fieldset>;
}

export function WorkoutFormatSummary({ value }: { value?: WorkoutFormat }) {
  if (!value) return null;
  const facts = value.type === 'standard' ? ['Vanlig økt'] : value.type === 'amrap' ? ['AMRAP', value.durationSeconds === undefined ? 'Tidsramme ikke valgt' : `Tidsramme: ${timeLabel(value.durationSeconds)}`] : ['Intervaller', value.workSeconds === undefined ? 'Arbeidstid ikke valgt' : `Arbeidstid: ${timeLabel(value.workSeconds)}`, value.restSeconds === undefined ? 'Pause ikke valgt' : `Pause: ${timeLabel(value.restSeconds)}`, value.rounds === undefined ? 'Runder ikke valgt' : `Runder: ${value.rounds}`];
  return <div className="grid min-w-0 gap-2"><ul aria-label="Øktform" className="flex min-w-0 list-none flex-wrap gap-2 p-0">{facts.map(fact => <li key={fact} className="rounded-md border bg-muted/50 px-2 py-1 text-sm">{fact}</li>)}</ul>{value.type === 'amrap' && <p className="text-sm text-muted-foreground">Gjenta hele øvelseslisten innenfor tidsrammen.</p>}{value.type === 'intervals' && <p className="text-sm text-muted-foreground">Arbeid og pause per øvelse. Hver runde gjentar hele listen.</p>}</div>;
}
