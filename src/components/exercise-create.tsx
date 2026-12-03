"use client";

import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { exerciseCreateSchema, type Exercise } from '@/domain/exercises';
import { useWorkoutRequest } from '@/hooks/use-workout-request';
import { useDraftGuard } from '@/components/navigation-guard';
import { ErrorState } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Field, FieldLabel, FieldDescription } from '@/components/ui/field';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { exerciseLabel } from '@/lib/exercise-labels';

export interface ExerciseDraftState {dirty: boolean; pending: boolean}

export function ExerciseCreateForm({ initialName = '', onCreated, onCancel, onStateChange }: {
  initialName?: string; onCreated: (exercise: Exercise) => void; onCancel: () => void; onStateChange: (state: ExerciseDraftState) => void;
}) {
  const id = useId(), busy = useRef(false), send = useWorkoutRequest();
  const [name, setName] = useState(initialName), [description, setDescription] = useState('');
  const [aliases, setAliases] = useState(''), [category, setCategory] = useState('unknown'), [equipment, setEquipment] = useState('');
  const [share, setShare] = useState(false), [pending, setPending] = useState(false), [error, setError] = useState('');
  const dirty = name !== initialName || !!description || !!aliases || category !== 'unknown' || !!equipment || share;
  useDraftGuard(dirty || pending);
  useEffect(() => {onStateChange({dirty, pending});}, [dirty, pending, onStateChange]);

  async function save(event: FormEvent) {
    event.preventDefault(); if (busy.current) return;
    const input = {name, description, aliases: aliases.split(',').map(value => value.trim()).filter(Boolean), category: category === 'unknown' ? null : category, equipment: equipment.trim() || null, share, requestId: crypto.randomUUID()};
    const parsed = exerciseCreateSchema.safeParse(input);
    if (!parsed.success) {setError('Skriv et navn og bekreft at den generelle øvelsen kan deles med andre.'); return;}
    busy.current = true; setPending(true); setError('');
    try {onCreated(await send<Exercise>('exercises', 'POST', {...parsed.data, requestId: undefined}));}
    catch (failure) {setError(failure instanceof Error ? failure.message : 'Øvelsen ble ikke lagret. Prøv igjen.');}
    finally {busy.current = false; setPending(false);}
  }

  return <form onSubmit={save} className="grid min-w-0 gap-5"><fieldset disabled={pending} className="grid min-w-0 gap-4">
    <Field><FieldLabel htmlFor={`${id}-name`}>Navn på øvelsen</FieldLabel><Input id={`${id}-name`} value={name} onChange={event => setName(event.target.value)} maxLength={160} required autoFocus/></Field>
    <Field><FieldLabel htmlFor={`${id}-aliases`}>Andre navn (valgfritt)</FieldLabel><Input id={`${id}-aliases`} value={aliases} onChange={event => setAliases(event.target.value)} maxLength={1000}/><FieldDescription>Skill navn med komma. De kan brukes i søk.</FieldDescription></Field>
    <Field><FieldLabel htmlFor={`${id}-description`}>Utførelse (valgfritt)</FieldLabel><Textarea id={`${id}-description`} value={description} onChange={event => setDescription(event.target.value)} maxLength={2000}/><FieldDescription>Generell utførelse. Personlige sett, repetisjoner og notater legges på treningsøkten.</FieldDescription></Field>
    <Field><FieldLabel htmlFor={`${id}-category`}>Kategori</FieldLabel><Select value={category} onValueChange={setCategory}><SelectTrigger id={`${id}-category`} className="w-full"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="unknown">Ikke oppgitt</SelectItem>{['strength', 'stretching', 'cardio', 'mobility', 'balance', 'other'].map(value => <SelectItem key={value} value={value}>{exerciseLabel(value)}</SelectItem>)}</SelectContent></Select></Field>
    <Field><FieldLabel htmlFor={`${id}-equipment`}>Utstyr (valgfritt)</FieldLabel><Input id={`${id}-equipment`} value={equipment} onChange={event => setEquipment(event.target.value)} maxLength={80}/></Field>
    <div className="flex items-start gap-3 rounded-lg border p-4"><Checkbox id={`${id}-share`} checked={share} onCheckedChange={value => setShare(value === true)} className="mt-1"/><div className="grid min-w-0 gap-2"><label htmlFor={`${id}-share`} className="text-sm font-medium leading-relaxed">Del denne generelle øvelsen med alle LifeHint-brukere</label><p className="subtle">Ikke ta med private helseopplysninger. Den delte øvelsen blir i fellesregisteret også hvis kontoen din slettes.</p></div></div>
  </fieldset>{error && <ErrorState message={error}/>}<div className="flex flex-wrap justify-end gap-2"><Button type="button" variant="outline" disabled={pending} onClick={onCancel}>Avbryt</Button><Button type="submit" disabled={pending || !share || !name.trim()}>{pending ? 'Lagrer …' : 'Opprett felles øvelse'}</Button></div></form>;
}
