"use client";

import { useId, useRef, useState } from 'react';
import { Minus, Plus, Dumbbell, Layers, Repeat2, Timer, Flame, TrendingDown, Percent, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import type { WorkoutExercise } from '@/domain/workouts';
import { WorkoutNumberSlider } from './workout-number-slider';

export type WorkoutPrescriptionValue = Pick<WorkoutExercise, 'weightKg' | 'sets' | 'repetitions' | 'repetitionMode' | 'durationSeconds' | 'dropset'>;

type DropsetStep = Extract<NonNullable<WorkoutPrescriptionValue['dropset']>, { steps: unknown }>['steps'][number];

function weightLabel(weight: number) {
  return `${weight.toLocaleString('nb-NO', { maximumFractionDigits: 20 })} kg`;
}

function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60), remainder = seconds % 60;
  return minutes > 0 ? `${minutes} min${remainder > 0 ? ` ${remainder} sek` : ''}` : `${seconds} sek`;
}

interface OptionalNumberProps {
  label: string;
  labelPrefix: string;
  value?: number;
  onChange: (value: number | undefined) => void;
  min: number;
  max: number;
  step?: number;
  presets: readonly number[];
  format?: (value: number) => string;
  editable?: boolean;
  disabled?: boolean;
}

function OptionalNumber({ label, labelPrefix, value, onChange, min, max, step = 1, presets, format = String, editable = false, disabled = false }: OptionalNumberProps) {
  const id = useId(), labelId = `${id}-label`, outputId = `${id}-value`;
  const accessibleLabel = `${labelPrefix}: ${label.toLocaleLowerCase('nb-NO')}`;
  function adjust(direction: number) {
    onChange(Math.max(min, Math.min(max, (value ?? 0) + direction * step)));
  }
  return <Field aria-labelledby={labelId} className="min-w-0 gap-2">
    <FieldLabel id={labelId} htmlFor={outputId}><span className="sr-only">{labelPrefix}: </span>{label}</FieldLabel>
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div className="flex min-w-0 items-center gap-2">
        <Button type="button" variant="outline" size="icon" className="size-10" aria-label={`${labelPrefix}: Reduser ${label.toLocaleLowerCase('nb-NO')}`} disabled={disabled || value === undefined || value <= min} onClick={() => adjust(-1)}><Minus aria-hidden="true"/></Button>
        {editable ? <Input id={outputId} disabled={disabled} className="h-10 w-24 min-w-0 text-center tabular-nums" type="number" inputMode="decimal" min={min} max={max} step="any" value={value ?? ''} onChange={event => {
          const text = event.currentTarget.value;
          if (text === '') onChange(undefined);
          else { const number = Number(text); if (Number.isFinite(number)) onChange(number); }
        }}/> : <output id={outputId} aria-labelledby={labelId} aria-live="polite" className="min-w-20 text-center text-sm tabular-nums">{value === undefined ? <span className="text-muted-foreground">Ikke valgt</span> : format(value)}</output>}
        <Button type="button" variant="outline" size="icon" className="size-10" aria-label={`${labelPrefix}: Øk ${label.toLocaleLowerCase('nb-NO')}`} disabled={disabled || value !== undefined && value >= max} onClick={() => adjust(1)}><Plus aria-hidden="true"/></Button>
      </div>
      {value !== undefined && <Button type="button" variant="ghost" disabled={disabled} className="h-10 px-2 text-muted-foreground" aria-label={`${labelPrefix}: Fjern ${label.toLocaleLowerCase('nb-NO')}`} onClick={() => onChange(undefined)}>Fjern</Button>}
    </div>
    {editable && <output aria-labelledby={labelId} aria-live="polite" className="text-sm text-muted-foreground tabular-nums">{value === undefined ? 'Ikke valgt' : format(value)}</output>}
    <div className="flex flex-wrap gap-2" role="group" aria-label={`${accessibleLabel}, hurtigvalg`}>
      {presets.map(preset => <Button key={preset} type="button" variant={value === preset ? 'secondary' : 'outline'} size="sm" disabled={disabled} className="h-10 min-w-10" aria-pressed={value === preset} aria-label={`${labelPrefix}: Velg ${format(preset)} for ${label.toLocaleLowerCase('nb-NO')}`} onClick={() => onChange(preset)}>{format(preset)}</Button>)}
    </div>
  </Field>;
}

export function WorkoutPrescriptionFields({ value, onChange, labelPrefix, disabled = false, hideSets = false, hideDuration = false, onAmrap }: { value: WorkoutPrescriptionValue; onChange: (next: WorkoutPrescriptionValue) => void; labelPrefix: string; disabled?: boolean; hideSets?: boolean; hideDuration?: boolean; onAmrap?: () => void }) {
  const dropsetId = useId(), failureId = useId();
  const previousRepetitions = useRef<number | undefined>(undefined);
  const steps = value.dropset && 'steps' in value.dropset ? value.dropset.steps : undefined;
  const [rowKeys, setRowKeys] = useState(() => (steps ?? []).map((_, index) => `initial-${index}`));
  const rowSequence = useRef(0);
  // UI-only keys stay outside the saved prescription and preserve surviving rows.
  const currentRowKeys = (steps ?? []).map((_, index) => rowKeys[index] ?? `incoming-${index}`);
  function newRowKey() { return `added-${rowSequence.current++}`; }
  function startSteps() {
    setRowKeys([newRowKey()]);
    onChange({ ...value, dropset: { steps: [{}] } });
  }
  function setValue(key: 'weightKg' | 'sets' | 'repetitions' | 'durationSeconds', nextValue: number | undefined) {
    const next = { ...value };
    if (nextValue === undefined) delete next[key];
    else next[key] = nextValue;
    onChange(next);
  }
  function setStepValue(index: number, key: keyof DropsetStep, nextValue: number | undefined) {
    if (!steps) return;
    const next = steps.map((step, stepIndex) => {
      if (stepIndex !== index) return step;
      const changed = { ...step };
      if (nextValue === undefined) delete changed[key];
      else changed[key] = nextValue;
      return changed;
    });
    onChange({ ...value, dropset: { steps: next } });
  }
  function addStep() {
    if (!steps || steps.length >= 10) return;
    setRowKeys([...currentRowKeys, newRowKey()]);
    onChange({ ...value, dropset: { steps: [...steps, {}] } });
  }
  function removeStep(index: number) {
    if (!steps || steps.length <= 1) return;
    setRowKeys(currentRowKeys.filter((_, stepIndex) => stepIndex !== index));
    onChange({ ...value, dropset: { steps: steps.filter((_, stepIndex) => stepIndex !== index) } });
  }
  return <div className="grid min-w-0 gap-5">
    <FieldDescription>Valgfritt opplegg. Velg bare verdiene du vil ha med.</FieldDescription>
    <OptionalNumber label="Vekt (kg)" labelPrefix={labelPrefix} value={value.weightKg} onChange={next=>setValue('weightKg',next)} min={0} max={1000} step={0.25} presets={[]} format={weightLabel} disabled={disabled} editable/>
    <div className="grid min-w-0 gap-5">
      {!hideSets && <div className="grid min-w-0 content-start gap-2"><WorkoutNumberSlider label="Antall sett" labelPrefix={labelPrefix} value={value.sets} onChange={next => setValue('sets', next)} min={1} max={30} initialMax={10} disabled={disabled}/>{onAmrap && <Button type="button" variant="link" className="h-auto min-h-10 justify-self-start whitespace-normal px-0 text-left" disabled={disabled} onClick={onAmrap}>AMRAP for hele økten</Button>}</div>}
      <div className="grid min-w-0 content-start gap-3">{value.repetitionMode !== 'to_failure' && <WorkoutNumberSlider label="Repetisjoner" labelPrefix={labelPrefix} value={value.repetitions} onChange={next => setValue('repetitions', next)} min={1} max={200} initialMax={30} disabled={disabled}/>}
        <Field orientation="horizontal" className="items-center gap-3"><Checkbox id={failureId} disabled={disabled} checked={value.repetitionMode === 'to_failure'} onCheckedChange={checked => {
          const next = { ...value };
          if (checked === true) { previousRepetitions.current = value.repetitions; delete next.repetitions; next.repetitionMode = 'to_failure'; }
          else { delete next.repetitionMode; if (previousRepetitions.current !== undefined) next.repetitions = previousRepetitions.current; }
          onChange(next);
        }}/><FieldLabel htmlFor={failureId} className="min-h-10"><span className="sr-only">{labelPrefix}: </span>Til utmattelse</FieldLabel></Field>
      </div>
    </div>
    {!hideDuration && <WorkoutNumberSlider label="Varighet" labelPrefix={labelPrefix} value={value.durationSeconds} onChange={next => setValue('durationSeconds', next)} min={Math.min(15, value.durationSeconds ?? 15)} max={14400} initialMax={1800} step={15} format={durationLabel} disabled={disabled}/>}
    <div className="grid min-w-0 gap-4 rounded-lg border p-3">
      <Field orientation="horizontal" className="items-center gap-3">
        <Checkbox id={dropsetId} disabled={disabled} className="size-5" checked={value.dropset !== undefined} onCheckedChange={checked => {
          if (checked === true) startSteps();
          else { const next = { ...value }; delete next.dropset; setRowKeys([]); onChange(next); }
        }}/>
        <FieldLabel htmlFor={dropsetId} className="min-h-10"><span className="sr-only">{labelPrefix}: </span>Dropsett</FieldLabel>
      </Field>
      {steps && <div className="grid min-w-0 gap-4">
        {steps.map((step, index) => <fieldset key={currentRowKeys[index]} className="grid min-w-0 gap-5 rounded-lg border p-3">
          <legend className="px-1 text-sm font-medium">Trinn {index + 1}</legend>
          <OptionalNumber label="Vekt (kg)" labelPrefix={`${labelPrefix}, trinn ${index + 1}`} value={step.weightKg} onChange={next => setStepValue(index, 'weightKg', next)} min={0} max={1000} step={0.25} presets={[5, 10, 15, 20, 30]} format={weightLabel} disabled={disabled} editable/>
          <OptionalNumber label="Repetisjoner" labelPrefix={`${labelPrefix}, trinn ${index + 1}`} value={step.repetitions} onChange={next => setStepValue(index, 'repetitions', next)} min={1} max={200} presets={[5, 8, 10, 12]} disabled={disabled}/>
          {steps.length > 1 && <Button type="button" variant="ghost" disabled={disabled} className="min-h-10 justify-self-start" onClick={() => removeStep(index)}>Fjern trinn {index + 1}</Button>}
        </fieldset>)}
        <Button type="button" variant="outline" disabled={disabled || steps.length >= 10} onClick={addStep}><Plus aria-hidden="true"/>Legg til trinn</Button>
      </div>}
      {value.dropset !== undefined && !steps && <div className="grid min-w-0 gap-3">
        <FieldDescription>Dette dropsettet bruker et tidligere oppsett. Velg egne trinn for å angi vekt og repetisjoner for hvert trinn.</FieldDescription>
        <WorkoutPrescriptionSummary value={{ dropset: value.dropset }}/>
        <Button type="button" variant="outline" disabled={disabled} onClick={startSteps}>Bruk egne trinn</Button>
      </div>}
    </div>
  </div>;
}

export function WorkoutPrescriptionSummary({ value }: { value: WorkoutPrescriptionValue }) {
  const facts: {text:string;icon:LucideIcon}[] = [];
  if (value.weightKg !== undefined) facts.push({text:weightLabel(value.weightKg),icon:Dumbbell});
  if (value.sets !== undefined) facts.push({text:`${value.sets} sett`,icon:Layers});
  if (value.repetitionMode === 'to_failure') facts.push({text:'Til utmattelse',icon:Flame});
  else if (value.repetitions !== undefined) facts.push({text:`${value.repetitions} ${value.repetitions === 1 ? 'repetisjon' : 'repetisjoner'}`,icon:Repeat2});
  if (value.durationSeconds !== undefined) facts.push({text:durationLabel(value.durationSeconds),icon:Timer});
  if (value.dropset !== undefined) {
    facts.push({text:'Dropsett',icon:TrendingDown});
    if (!('steps' in value.dropset)) {
      if (value.dropset.drops !== undefined) facts.push({text:`${value.dropset.drops} dropp`,icon:TrendingDown});
      if (value.dropset.repetitions !== undefined) facts.push({text:`${value.dropset.repetitions} ${value.dropset.repetitions === 1 ? 'repetisjon' : 'repetisjoner'} per dropp`,icon:Repeat2});
      if (value.dropset.reductionPercent !== undefined) facts.push({text:`${value.dropset.reductionPercent} % reduksjon`,icon:Percent});
    }
  }
  if (facts.length === 0) return null;
  const steps = value.dropset && 'steps' in value.dropset ? value.dropset.steps : undefined;
  return <div className="grid min-w-0 gap-2"><ul aria-label="Opplegg" className="flex min-w-0 list-none flex-wrap gap-2 p-0">{facts.map(({text,icon:Icon}) => <li key={text} className="inline-flex items-center gap-1.5 rounded-md border bg-muted/50 px-2 py-1 text-sm"><Icon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground"/>{text}</li>)}</ul>
    {steps && <ol aria-label="Trinn i dropsettet" className="grid min-w-0 list-none gap-2 p-0">{steps.map((step, index) => <li key={index} className="rounded-md border bg-muted/50 px-2 py-1 text-sm">{`Trinn ${index + 1}: ${step.weightKg === undefined ? 'vekt ikke valgt' : weightLabel(step.weightKg)} · ${step.repetitions === undefined ? 'repetisjoner ikke valgt' : `${step.repetitions} ${step.repetitions === 1 ? 'repetisjon' : 'repetisjoner'}`}`}</li>)}</ol>}
  </div>;
}
