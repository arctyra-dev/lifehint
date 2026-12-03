"use client";

import { useId, useRef, useState, type FormEvent } from 'react';
import type { WorkoutProgram } from '@/domain/workouts';
import { useDraftGuard } from '@/components/navigation-guard';
import { useWorkoutRequest } from '@/hooks/use-workout-request';
import { ErrorState } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field, FieldLabel } from '@/components/ui/field';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

export function WorkoutProgramEditor({ program, onClose, onSaved }: { program?: WorkoutProgram; onClose: () => void; onSaved: (saved:WorkoutProgram) => void }) {
  const [name, setName] = useState(program?.name ?? '');
  const [pending, setPending] = useState(false), [error, setError] = useState('');
  const busy = useRef(false), send = useWorkoutRequest(), nameId = useId();
  const dirty = name !== (program?.name ?? '');
  useDraftGuard(dirty || pending);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    const trimmed = name.trim();
    if (!trimmed || trimmed.length > 160) { setError('Skriv et navn på opptil 160 tegn.'); return; }
    busy.current = true; setPending(true); setError('');
    try {
      const saved=program ? await send<WorkoutProgram>(`workout-programs/${program.id}`, 'PATCH', { name: trimmed, expectedRevision: program.revision }) : await send<WorkoutProgram>('workout-programs', 'POST', { name: trimmed });
      onSaved(saved);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Oppsettet ble ikke lagret. Prøv igjen.'); }
    finally { busy.current = false; setPending(false); }
  }

  return <Dialog open onOpenChange={open => { if (!open && !pending && (!dirty || window.confirm('Forkaste det ulagrede treningsoppsettet?'))) onClose(); }}>
    <DialogContent><DialogHeader><DialogTitle>{program ? 'Endre navn på oppsett' : 'Nytt oppsett'}</DialogTitle><DialogDescription>Samle flere treningsøkter i et navngitt oppsett.</DialogDescription></DialogHeader>
      <form onSubmit={save} className="grid min-w-0 gap-5"><fieldset disabled={pending} className="grid min-w-0 gap-5"><Field><FieldLabel htmlFor={nameId}>Navn på oppsettet</FieldLabel><Input id={nameId} required maxLength={160} value={name} onChange={event => setName(event.target.value)}/></Field></fieldset>
        {error && <ErrorState message={error}/>}
        <DialogFooter><Button type="button" variant="outline" disabled={pending} onClick={onClose}>Avbryt</Button><Button type="submit" disabled={pending}>{pending ? 'Lagrer …' : program ? 'Lagre navn' : 'Lagre oppsett'}</Button></DialogFooter>
      </form>
    </DialogContent>
  </Dialog>;
}
