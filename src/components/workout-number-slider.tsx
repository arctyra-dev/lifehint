"use client";

import { useId, useRef, useState } from 'react';
import {Plus,Minus} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { workoutSliderLimits,workoutSliderMaximum } from './workout-slider-range';

interface WorkoutNumberSliderProps {
  label: string;
  labelPrefix: string;
  value?: number;
  onChange: (value: number | undefined) => void;
  min: number;
  max: number;
  initialMax?: number;
  step?: number;
  format?: (value: number) => string;
  disabled?: boolean;
}

export function WorkoutNumberSlider({ label, labelPrefix, value, onChange, min, max, initialMax = max, step = 1, format = String, disabled = false }: WorkoutNumberSliderProps) {
  const id = useId();
  const startingMax=Math.min(max,Math.max(min,initialMax));
  const [requestedMax,setRequestedMax]=useState(()=>workoutSliderMaximum(startingMax,max,value,startingMax));
  const visibleMax=workoutSliderMaximum(startingMax,max,value,requestedMax);
  // Remember an incoming higher value's range before the next pointer movement.
  if(visibleMax>requestedMax)setRequestedMax(visibleMax);
  const limits=workoutSliderLimits(startingMax,max),rangeIndex=limits.indexOf(visibleMax);
  const nextMax=limits[rangeIndex+1],previousMax=limits[rangeIndex-1];
  const canShrink=previousMax!==undefined&&(value===undefined||value<=previousMax);
  const pointer = useRef<{ id: number; changed: boolean; unknown: boolean } | null>(null);
  const selected = value !== undefined, name = `${labelPrefix}: ${label}`;
  return <div role="group" aria-labelledby={`${id}-label`} data-selected={selected} className="grid min-w-0 gap-2">
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2"><span id={`${id}-label`} className="text-sm font-medium">{label}</span><output aria-live="polite" className="rounded-md bg-muted px-2 py-1 text-sm tabular-nums">{selected ? format(value) : 'Ikke valgt'}</output></div>
    <div className="flex min-w-0 items-start gap-2"><div className="min-w-0 flex-1 px-2.5">
      <Slider min={min} max={visibleMax} step={step} value={[value ?? min]} disabled={disabled}
        className={`min-h-10 ${selected ? '' : '[&_[data-slot=slider-track]]:border [&_[data-slot=slider-track]]:border-dashed [&_[data-slot=slider-range]]:bg-transparent [&_[data-slot=slider-thumb]]:border-dashed [&_[data-slot=slider-thumb]]:border-muted-foreground'}`}
        thumbProps={{ 'aria-label': name, 'aria-valuenow': value ?? min, 'aria-valuetext': selected ? format(value) : 'Ikke valgt' }}
        onValueChange={([next]) => {
          if (disabled || next === undefined) return;
          if (pointer.current) pointer.current.changed = true;
          onChange(next);
        }}
        onPointerDownCapture={event => {
          if (disabled || !event.isPrimary || event.button !== 0) { pointer.current = null; event.preventDefault(); return; }
          pointer.current = { id: event.pointerId, changed: false, unknown: !selected };
        }}
        onPointerUpCapture={event => {
          const active = pointer.current;
          pointer.current = null;
          if (!disabled && active?.id === event.pointerId && active.unknown && !active.changed && event.isPrimary && event.button === 0) onChange(min);
        }}
        onPointerCancel={() => { pointer.current = null; }}
        onLostPointerCapture={() => { pointer.current = null; }}
        onKeyDown={event => {
          if (disabled) { event.preventDefault(); return; }
          if (!selected && ['Home', 'ArrowLeft', 'ArrowDown', 'Enter', ' '].includes(event.key)) { event.preventDefault(); onChange(min); }
        }}/>
      <div aria-hidden="true" className="flex min-w-0 justify-between gap-4 text-xs text-muted-foreground"><span>{format(min)}</span><span className="text-right">{format(visibleMax)}</span></div>
    </div><div className="flex shrink-0 gap-1">
      {canShrink&&<Button type="button" variant="outline" size="icon" className="size-10" disabled={disabled} aria-label={`${name}: Mindre område, maks ${format(previousMax)}`} title={`Mindre område, maks ${format(previousMax)}`} onClick={()=>{if(!disabled)setRequestedMax(previousMax);}}><Minus aria-hidden="true"/></Button>}
      {nextMax!==undefined&&<Button type="button" variant="outline" size="icon" className="size-10" disabled={disabled} aria-label={`${name}: Utvid område til ${format(nextMax)}`} title={`Utvid område til ${format(nextMax)}`} onClick={()=>{if(!disabled)setRequestedMax(nextMax);}}><Plus aria-hidden="true"/></Button>}
    </div></div>
    {selected && <Button type="button" variant="ghost" size="sm" className="min-h-10 justify-self-start px-2 text-muted-foreground" disabled={disabled} aria-label={`${labelPrefix}: Fjern ${label.toLocaleLowerCase('nb-NO')}`} onClick={() => onChange(undefined)}>Fjern {label.toLocaleLowerCase('nb-NO')}</Button>}
  </div>;
}
