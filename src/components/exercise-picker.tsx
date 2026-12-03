"use client";

import { useState, type ComponentProps } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { Exercise } from '@/domain/exercises';
import { ExerciseBrowser } from './exercise-browser';
import { ExerciseGuide } from './exercise-guide';
import { ExerciseCreateForm, type ExerciseDraftState } from './exercise-create';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';

export function ExercisePicker({ onSelect, onClose, onCloseAutoFocus }: {onSelect: (exercise: Exercise) => void; onClose: () => void; onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus']}) {
  const [guide, setGuide] = useState<Exercise | null>(null), [create, setCreate] = useState<string | null>(null);
  const [draft, setDraft] = useState<ExerciseDraftState>({dirty: false, pending: false});
  return <Dialog open onOpenChange={open => {if (!open && !draft.pending && (!draft.dirty || window.confirm('Forkaste den ulagrede øvelsen?'))) onClose();}}><DialogContent className="min-[640px]:max-w-3xl" onCloseAutoFocus={onCloseAutoFocus}><DialogHeader><DialogTitle>{create !== null ? 'Ny felles øvelse' : guide ? guide.name : 'Velg øvelse'}</DialogTitle><DialogDescription>{create !== null ? 'Legg en generell øvelse til fellesregisteret.' : 'Finn øvelsen og legg den til i treningsøkten.'}</DialogDescription></DialogHeader>
    <div hidden={create !== null || !!guide}><ExerciseBrowser onInspect={setGuide} onChoose={onSelect} onCreate={setCreate}/></div>
    {create !== null ? <ExerciseCreateForm initialName={create} onStateChange={setDraft} onCancel={() => {setCreate(null); setDraft({dirty: false, pending: false});}} onCreated={onSelect}/> : guide ? <><Button type="button" variant="outline" className="w-fit" onClick={() => setGuide(null)}><ArrowLeft aria-hidden="true"/>Tilbake til søket</Button><ExerciseGuide exercise={guide}/><Button type="button" onClick={() => onSelect(guide)}>Velg denne øvelsen</Button></> : null}
  </DialogContent></Dialog>;
}
