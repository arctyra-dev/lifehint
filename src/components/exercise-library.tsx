"use client";

import { useState } from 'react';
import { Plus } from 'lucide-react';
import type { Exercise } from '@/domain/exercises';
import { PageHeading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { TrainingNavigation } from './training-subnavigation';
import { ExerciseBrowser } from './exercise-browser';
import { ExerciseGuideDialog, LibraryCredit } from './exercise-guide';
import { ExerciseCreateForm, type ExerciseDraftState } from './exercise-create';

export function ExerciseLibrary() {
  const [guide, setGuide] = useState<Exercise | null>(null), [create, setCreate] = useState<string | null>(null), [version, setVersion] = useState(0);
  const [draft, setDraft] = useState<ExerciseDraftState>({dirty: false, pending: false});
  function close() {setCreate(null); setDraft({dirty: false, pending: false});}
  return <><PageHeading title="Øvelser" description="Finn utførelse og velg øvelser fra fellesregisteret." action={<Button onClick={() => setCreate('')}><Plus aria-hidden="true"/>Ny øvelse</Button>}/><TrainingNavigation/><ExerciseBrowser version={version} onInspect={setGuide} onCreate={setCreate}/><LibraryCredit/>
    {guide && <ExerciseGuideDialog id={guide.id} name={guide.name} onClose={() => setGuide(null)}/>}
    {create !== null && <Dialog open onOpenChange={open => {if (!open && !draft.pending && (!draft.dirty || window.confirm('Forkaste den ulagrede øvelsen?'))) close();}}><DialogContent><DialogHeader><DialogTitle>Ny felles øvelse</DialogTitle><DialogDescription>Øvelsen blir tilgjengelig for alle LifeHint-brukere.</DialogDescription></DialogHeader><ExerciseCreateForm initialName={create} onStateChange={setDraft} onCancel={close} onCreated={exercise => {close(); setVersion(value => value + 1); setGuide(exercise);}}/></DialogContent></Dialog>}
  </>;
}
