"use client";

import Image from 'next/image';
import { useEffect, useId, useState } from 'react';
import { BookOpen, ChevronDown, Dumbbell, Plus, Search } from 'lucide-react';
import type { Exercise, ExercisePage } from '@/domain/exercises';
import { exerciseLabel } from '@/lib/exercise-labels';
import { useResource } from '@/hooks/use-resource';
import { ErrorState, Loading } from '@/components/common';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Field, FieldLabel } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import styles from './exercise-library.module.css';

function Thumbnail({ exercise }: {exercise: Exercise}) {
  const [loadedUrl, setLoadedUrl] = useState<string>();
  const [failedUrl, setFailedUrl] = useState<string>();
  const media = exercise.media[0];
  const imageVisible = !!media && loadedUrl === media.url && failedUrl !== media.url;
  return <div className={styles.thumbnail} aria-hidden="true">
    {!imageVisible && <Dumbbell/>}
    {media && failedUrl !== media.url && <Image src={media.url} width={76} height={76} unoptimized alt="" referrerPolicy="no-referrer" data-loaded={imageVisible} onLoad={() => setLoadedUrl(media.url)} onError={() => setFailedUrl(media.url)}/>}
  </div>;
}

export function ExerciseBrowser({ onInspect, onChoose, onCreate, version = 0 }: {
  onInspect: (exercise: Exercise) => void; onChoose?: (exercise: Exercise) => void; onCreate: (name: string) => void; version?: number;
}) {
  const id = useId();
  const [query, setQuery] = useState(''), [delayed, setDelayed] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [category, setCategory] = useState('__all'), [equipment, setEquipment] = useState('__all'), [muscle, setMuscle] = useState('__all'), [offset, setOffset] = useState(0);
  useEffect(() => {const timer = setTimeout(() => setDelayed(query), 200); return () => clearTimeout(timer);}, [query]);
  const params = new URLSearchParams({q: delayed, limit: '20', offset: String(offset)});
  if (category !== '__all') params.set('category', category);
  if (equipment !== '__all') params.set('equipment', equipment);
  if (muscle !== '__all') params.set('muscle', muscle);
  const resource = useResource<ExercisePage>(`exercises?${params}`);
  const reload = resource.reload;
  useEffect(() => {if (version) reload();}, [version, reload]);
  const loading = resource.loading || query !== delayed;
  const filterValues = resource.data?.filters;
  const activeFilters = [category, equipment, muscle].filter(value => value !== '__all').length;

  function filter(label: string, value: string, values: string[], setValue: (value: string) => void, suffix: string) {
    return <Field><FieldLabel htmlFor={`${id}-${suffix}`}>{label}</FieldLabel><Select value={value} onValueChange={next => {setValue(next); setOffset(0);}}><SelectTrigger id={`${id}-${suffix}`} className="w-full"><SelectValue>{value === '__all' ? 'Alle' : exerciseLabel(value)}</SelectValue></SelectTrigger><SelectContent><SelectItem value="__all">Alle</SelectItem>{values.map(option => <SelectItem key={option} value={option}>{exerciseLabel(option)}</SelectItem>)}</SelectContent></Select></Field>;
  }

  return <div className="grid min-w-0 gap-5">
    <Field><FieldLabel htmlFor={`${id}-search`}>Søk etter øvelse</FieldLabel><div className="relative"><Search aria-hidden="true" className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"/><Input id={`${id}-search`} type="search" className="pl-9" placeholder="Navn eller annet navn, også på engelsk" value={query} maxLength={160} onChange={event => {setQuery(event.target.value); setOffset(0);}}/></div></Field>
    <div className="grid gap-3"><Button type="button" variant="outline" className={styles.filterToggle} aria-expanded={filtersOpen} aria-controls={`${id}-filters`} onClick={() => setFiltersOpen(open => !open)}>{activeFilters ? `Filtre (${activeFilters})` : 'Filtre'}<ChevronDown aria-hidden="true"/></Button><div id={`${id}-filters`} className={styles.filters} data-mobile-open={filtersOpen}>{filter('Kategori', category, filterValues?.categories ?? [], setCategory, 'category')}{filter('Utstyr', equipment, filterValues?.equipment ?? [], setEquipment, 'equipment')}{filter('Muskelgruppe', muscle, filterValues?.muscles ?? [], setMuscle, 'muscle')}</div></div>
    {loading && <Loading/>}{resource.error && <ErrorState message={resource.error} retry={resource.reload}/>}
    {!loading && resource.data && <><p className="subtle" role="status">{resource.data.total} {resource.data.total === 1 ? 'øvelse' : 'øvelser'}{offset > 0 ? ` · fra ${offset + 1}` : ''}</p><div className={`${styles.cards} ${onChoose ? styles.pickerCards : ''}`}>{resource.data.exercises.map(exercise => <article key={exercise.id} aria-label={exercise.name} className={styles.card}><Thumbnail exercise={exercise}/><div className={styles.body}><h3 className="font-semibold leading-snug">{exercise.name}</h3><div className={styles.meta}>{exercise.category && <Badge variant="secondary">{exerciseLabel(exercise.category)}</Badge>}{exercise.equipment && <Badge variant="outline">{exerciseLabel(exercise.equipment)}</Badge>}</div>{exercise.primaryMuscles.length > 0 && <p className="subtle">{exercise.primaryMuscles.map(exerciseLabel).join(', ')}</p>}<div className="flex flex-wrap gap-2"><Button type="button" variant="outline" size="sm" className="min-h-11" onClick={() => onInspect(exercise)} aria-label={`Se veiledning for ${exercise.name}`}><BookOpen aria-hidden="true"/>Se veiledning</Button>{onChoose && <Button type="button" size="sm" className="min-h-11" onClick={() => onChoose(exercise)} aria-label={`Velg ${exercise.name}`}>Velg</Button>}</div></div></article>)}</div>
      {resource.data.exercises.length === 0 && <div className="rounded-lg border border-dashed p-5"><p className="font-medium">Ingen øvelser funnet</p><p className="prose-note mt-2">Prøv et annet navn eller færre filtre. Du kan også legge til øvelsen.</p></div>}
      <div className="flex flex-wrap items-center justify-between gap-3"><Button type="button" variant="outline" onClick={() => onCreate(query)}><Plus aria-hidden="true"/>Legg til manglende øvelse</Button><div className="flex gap-2">{offset > 0 && <Button type="button" variant="outline" onClick={() => setOffset(Math.max(0, offset - 20))}>Forrige</Button>}{resource.data.nextOffset !== null && <Button type="button" variant="outline" onClick={() => setOffset(resource.data!.nextOffset!)}>Neste øvelser</Button>}</div></div></>}
  </div>;
}
