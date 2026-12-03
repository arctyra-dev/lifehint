"use client";

import Image from 'next/image';
import { useState, type RefObject } from 'react';
import type { Exercise } from '@/domain/exercises';
import { exerciseLabel } from '@/lib/exercise-labels';
import { useResource } from '@/hooks/use-resource';
import { ErrorState, Loading } from '@/components/common';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import styles from './exercise-library.module.css';

export function LibraryCredit() {
  return <p className={styles.credit}>Exercise data by <a href="https://repdb.co/" target="_blank" rel="noopener noreferrer">RepDB (repdb.co)</a>. Illustrasjoner og bibliotektekst brukes med kreditering under <a href="https://github.com/RepDB/exercise-dataset/blob/main/LICENSE-DATA.md" target="_blank" rel="noopener noreferrer">RepDB Free Tier License</a>.</p>;
}

function ExerciseImage({ media, name }: {media: Exercise['media'][number]; name: string}) {
  const [failed, setFailed] = useState(false);
  const position = media.position === 'start' ? 'Startposisjon' : media.position === 'peak' ? 'Sluttposisjon' : 'Utførelse';
  return <figure className={styles.figure}>{failed ? <p className="subtle">Bildet kunne ikke lastes.</p> : <Image src={media.url} width={512} height={512} unoptimized alt={`${name}: ${position.toLowerCase()}`} onError={() => setFailed(true)} referrerPolicy="no-referrer"/>}<figcaption className={styles.caption}>{position}</figcaption></figure>;
}

export function ExerciseGuide({ exercise }: {exercise: Exercise}) {
  const facts: [string, string | null][] = [
    ['Kategori', exercise.category && exerciseLabel(exercise.category)],
    ['Utstyr', exercise.equipment ? exerciseLabel(exercise.equipment) : exercise.isBodyweight ? 'Kroppsvekt' : null],
    ['Primære muskler', exercise.primaryMuscles.length ? exercise.primaryMuscles.map(exerciseLabel).join(', ') : null],
    ['Sekundære muskler', exercise.secondaryMuscles.length ? exercise.secondaryMuscles.map(exerciseLabel).join(', ') : null],
    ['Vanskelighetsgrad', exercise.difficulty && exerciseLabel(exercise.difficulty)],
    ['Bevegelse', [exercise.forceType, exercise.mechanic].filter(Boolean).map(value => exerciseLabel(value!)).join(', ') || null],
  ];
  return <div className="grid min-w-0 gap-5">
    <div className="flex flex-wrap items-center gap-2"><Badge variant="secondary">{exercise.source === 'repdb' ? 'RepDB' : 'Felles øvelse'}</Badge><span className="subtle">{exercise.language === 'en' ? 'Beskrivelse på engelsk' : 'Beskrivelse på norsk'}</span></div>
    {exercise.media.length > 0 && <div className={styles.media}>{exercise.media.map(media => <ExerciseImage key={media.url} media={media} name={exercise.name}/>)}</div>}
    <div lang={exercise.language} className="grid gap-5 break-words">
      {exercise.description && <p className="prose-note whitespace-pre-wrap">{exercise.description}</p>}
      {exercise.instructions.length > 0 && <section className="grid gap-3"><h3 className="font-semibold" lang="nb">Slik utføres øvelsen</h3><ol className={styles.steps}>{exercise.instructions.map((step, index) => <li key={index}>{step}</li>)}</ol></section>}
      {exercise.tips.length > 0 && <section className="grid gap-3"><h3 className="font-semibold" lang="nb">Teknikktips</h3><ul className="grid list-disc gap-2 pl-6 text-sm leading-relaxed">{exercise.tips.map((tip, index) => <li key={index}>{tip}</li>)}</ul></section>}
    </div>
    <dl className={styles.facts}>{facts.filter(([, value]) => value).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {exercise.goals.length > 0 && <div className="grid gap-2"><h3 className="text-sm font-semibold">Treningsområder i biblioteket</h3><div className={styles.meta}>{exercise.goals.map(goal => <Badge variant="outline" key={goal}>{exerciseLabel(goal)}</Badge>)}</div><p className="subtle">Beskriver øvelsen og bekrefter ikke måloppnåelse.</p></div>}
    {exercise.source === 'repdb' ? <LibraryCredit/> : <p className={styles.credit}>{exercise.credit.label}. En generell øvelse delt av LifeHint-fellesskapet.</p>}
  </div>;
}

export function ExerciseGuideDialog({ id, name, onClose, returnFocus }: {id: string; name: string; onClose: () => void; returnFocus?:RefObject<HTMLElement|null>}) {
  const resource = useResource<Exercise>(`exercises/${id}`);
  return <Dialog open onOpenChange={open => {if (!open) onClose();}}><DialogContent onCloseAutoFocus={event=>{if(returnFocus?.current){event.preventDefault();returnFocus.current.focus({preventScroll:true});}}}><DialogHeader><DialogTitle>{name}</DialogTitle><DialogDescription>Veiledning fra øvelsesregisteret.</DialogDescription></DialogHeader>{resource.loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}{resource.data && <ExerciseGuide exercise={resource.data}/>}</DialogContent></Dialog>;
}
