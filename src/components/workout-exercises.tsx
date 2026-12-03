"use client";

import {useEffect, useId, useRef, useState, type PointerEvent} from 'react';
import {BookOpen, ExternalLink, GripVertical} from 'lucide-react';
import type {WorkoutTemplate} from '@/contracts';
import {workoutGuidanceUrlSchema, type WorkoutFormat} from '@/domain/workouts';
import {Button} from './ui/button';
import {Tooltip,TooltipTrigger,TooltipContent} from './ui/tooltip';
import {ExerciseGuideDialog} from './exercise-guide';
import {WorkoutPrescriptionSummary} from './workout-prescription';
import {WorkoutFormatSummary} from './workout-format-fields';
import {displayExerciseOrder, exercisePresentation, moveExercise,exerciseDropTarget} from './workout-exercises-presentation';
import styles from './workout-exercises.module.css';

interface WorkoutExercisesProps {
  exercises: WorkoutTemplate['exercises'];
  format?: WorkoutFormat;
  exerciseOrder?: number[];
  onOrderChange?: (order: number[]) => void;
  pending?: boolean;
}
interface PointerDrag {pointerId: number; identity: number; startX: number; startY: number; scrollY:number;maxScroll:number;lastX:number;lastY:number;bounds:{identity:number;top:number;bottom:number}[];target:number;moved: boolean; order: number[]; inside: boolean}

export function WorkoutExercises({exercises, format, exerciseOrder, onOrderChange, pending = false}: WorkoutExercisesProps) {
  const [guide, setGuide] = useState<{id: string; name: string} | null>(null);
  const guideTrigger=useRef<HTMLButtonElement|null>(null);
  const [preview, setPreview] = useState<{identity: number; order: number[];offsetY:number} | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const handleRefs = useRef(new Map<number, HTMLButtonElement>());
  const cardRefs = useRef(new Map<number, HTMLLIElement>());
  const drag = useRef<PointerDrag | null>(null);
  const scrollFrame=useRef<number|null>(null);
  const focusAfterMove = useRef<{identity:number;order:number[]} | null>(null);
  const instructionsId = useId();
  const savedOrder = displayExerciseOrder(exercises.length, exerciseOrder);
  // Keep DOM identity/position stable during capture; only the visual card moves.
  const order = savedOrder;
  const editable = !!onOrderChange && exercises.length > 1;
  useEffect(()=>()=>{if(scrollFrame.current!==null)cancelAnimationFrame(scrollFrame.current);},[]);

  useEffect(() => {
    if (pending || focusAfterMove.current === null) return;
    const {identity,order:expected}=focusAfterMove.current;
    const current=displayExerciseOrder(exercises.length,exerciseOrder);
    const frame = requestAnimationFrame(() => {
      setAnnouncement(current.every((value,index)=>value===expected[index])?`${exercises[identity].name} flyttet til plass ${current.indexOf(identity)+1} av ${current.length}.`:'Flyttingen ble ikke lagret.');
      const handle = handleRefs.current.get(identity);
      handle?.focus({preventScroll: true});
      handle?.scrollIntoView({block: 'nearest', behavior: 'instant'});
      focusAfterMove.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [exerciseOrder,exercises, pending]);

  function commit(next: number[], identity: number) {
    if (pending || drag.current || !onOrderChange || next.every((value, index) => value === savedOrder[index])) return;
    focusAfterMove.current = {identity,order:next};
    setAnnouncement(`Flytter ${exercises[identity].name} …`);
    onOrderChange(next);
  }
  function cancelDrag() {
    drag.current = null;
    if(scrollFrame.current!==null)cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current=null;
    setPreview(null);
  }
  function updateDrag(active:PointerDrag) {
    const list=listRef.current?.getBoundingClientRect();
    active.inside=!!list&&active.lastX>=list.left&&active.lastX<=list.right&&active.lastY>=list.top-20&&active.lastY<=list.bottom+20;
    if(active.inside){
      const y=active.lastY+window.scrollY;
      active.target=exerciseDropTarget(active.bounds,y,active.target);
      active.order=moveExercise(savedOrder,active.identity,savedOrder.indexOf(active.target));
    }
    setPreview({identity:active.identity,order:active.order,offsetY:active.lastY-active.startY+window.scrollY-active.scrollY});
  }
  function autoScroll() {
    const active=drag.current;
    if(!active)return;
    if(active.moved){
      const before=window.scrollY;
      if(active.lastY<70)window.scrollTo({top:Math.max(0,before-12),behavior:'instant'});
      else if(active.lastY>window.innerHeight-90)window.scrollTo({top:Math.min(active.maxScroll,before+12),behavior:'instant'});
      if(before!==window.scrollY)updateDrag(active);
    }
    scrollFrame.current=requestAnimationFrame(autoScroll);
  }
  function startDrag(event: PointerEvent<HTMLButtonElement>, identity: number) {
    if (pending || !editable || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    event.currentTarget.focus({preventScroll: true});
    event.currentTarget.setPointerCapture(event.pointerId);
    const bounds=savedOrder.map(identity=>{const rect=cardRefs.current.get(identity)!.getBoundingClientRect();return {identity,top:rect.top+window.scrollY,bottom:rect.bottom+window.scrollY};});
    drag.current = {pointerId: event.pointerId, identity, startX: event.clientX, startY: event.clientY,scrollY:window.scrollY,maxScroll:Math.max(0,document.documentElement.scrollHeight-window.innerHeight),lastX:event.clientX,lastY:event.clientY,bounds,target:identity, moved: false, order: savedOrder, inside: true};
    scrollFrame.current=requestAnimationFrame(autoScroll);
  }
  function moveDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId || pending) return;
    if (!active.moved && Math.hypot(event.clientX - active.startX, event.clientY - active.startY) < 6) return;
    active.moved = true;
    active.lastX=event.clientX;active.lastY=event.clientY;
    updateDrag(active);
  }
  function finishDrag(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    cancelDrag();
    if (active.moved && active.inside) commit(active.order, active.identity);
  }

  return <div className={styles.sequence} onKeyDownCapture={event => {
    if (event.key === 'Escape' && drag.current) {event.preventDefault(); event.stopPropagation(); cancelDrag(); setAnnouncement('Flytting avbrutt.');}
  }}>
    <WorkoutFormatSummary value={format}/>
    {editable && <p id={instructionsId} className={styles.instructions}>Dra i håndtaket for å endre rekkefølgen. Med håndtaket i fokus kan du bruke piltastene.</p>}
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
    <ol ref={listRef} className={styles.list} aria-label="Øvelser i rekkefølge" aria-busy={pending}>
      {order.map((identity, position) => {
        const exercise = exercises[identity];
        const guidance = workoutGuidanceUrlSchema.safeParse(exercise.guidanceUrl);
        const source = exercisePresentation(exercise.description);
        const target=preview?.order.indexOf(preview.identity);
        const movingFrom=preview?savedOrder.indexOf(preview.identity):-1;
        return <li key={identity} ref={node => {if (node) cardRefs.current.set(identity, node); else cardRefs.current.delete(identity);}} className={styles.card} style={preview?.identity===identity&&!pending?{transform:`translateY(${preview.offsetY}px)`}:undefined} data-exercise-identity={identity} data-dragging={preview?.identity === identity && !pending || undefined} data-drop-before={target===position&&movingFrom>position||undefined} data-drop-after={target===position&&movingFrom<position||undefined} aria-label={`Øvelse ${position + 1}: ${exercise.name}`}>
          <div className={styles.heading}>
            <span className={styles.number} aria-hidden="true">{position + 1}</span>
            <h3 className={styles.title}>{exercise.name}</h3>
            <div className={styles.reorder}>
              {exercise.exerciseId && <Tooltip><TooltipTrigger asChild><Button type="button" variant="ghost" size="icon" className="size-10 text-muted-foreground" onClick={event => {guideTrigger.current=event.currentTarget;setGuide({id: exercise.exerciseId!, name: exercise.name});}} aria-label={`Se veiledning for ${exercise.name}`}><BookOpen aria-hidden="true"/></Button></TooltipTrigger><TooltipContent>Se veiledning</TooltipContent></Tooltip>}
              {guidance.success && <Tooltip><TooltipTrigger asChild><Button asChild variant="ghost" size="icon" className="size-10 text-muted-foreground"><a href={guidance.data} target="_blank" rel="noopener noreferrer" aria-label={`Åpne egen veiledning for ${exercise.name}`}><ExternalLink aria-hidden="true"/></a></Button></TooltipTrigger><TooltipContent>Egen veiledning</TooltipContent></Tooltip>}
              {editable && <Button ref={node => {if (node) handleRefs.current.set(identity, node); else handleRefs.current.delete(identity);}} type="button" variant="ghost" size="icon" className={`size-10 text-muted-foreground ${styles.handle}`} aria-label={`Flytt ${exercise.name}`} aria-describedby={instructionsId} disabled={pending} onPointerDown={event => startDrag(event, identity)} onPointerMove={moveDrag} onPointerUp={finishDrag} onPointerCancel={cancelDrag} onLostPointerCapture={cancelDrag} onClick={event => event.preventDefault()} onKeyDown={event => {
                if (pending || drag.current) return;
                const target = event.key === 'ArrowUp' ? position - 1 : event.key === 'ArrowDown' ? position + 1 : event.key === 'Home' ? 0 : event.key === 'End' ? order.length - 1 : null;
                if (target !== null) {event.preventDefault(); commit(moveExercise(savedOrder, identity, target), identity);}
              }}><GripVertical aria-hidden="true"/></Button>}
            </div>
          </div>
          <div className={styles.body}>
            <WorkoutPrescriptionSummary value={exercise}/>
            {source.facts.length > 0 && <div className={styles.source}><p className={styles.sourceLabel}>Opplysninger i kilden</p><dl className={styles.facts}>{source.facts.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl></div>}
            {source.description && <p className={styles.description}>{source.description}</p>}
            {source.facts.length > 0 && <details className={styles.original}><summary>Original beskrivelse</summary><p className={styles.description}>{source.original}</p></details>}
          </div>
        </li>;
      })}
    </ol>
    {guide && <ExerciseGuideDialog id={guide.id} name={guide.name} returnFocus={guideTrigger} onClose={() => setGuide(null)}/>}
  </div>;
}
