import type { WorkoutExercise } from './workouts';

const sourceDoseLabels = new Set([
  'Sett', 'Repetisjoner fra', 'Repetisjoner til',
  'Varighet fra (minutter, kildeverdi)', 'Varighet til (minutter, kildeverdi)',
  'Lengde (meter, kildeverdi)', 'Dropsett (kildeverdi)', 'Droppsett (kildeverdi)',
]);
const bounded = (value: string, maximum: number) => value.length > maximum ? `${value.slice(0, maximum - 1)}…` : value;
const numberLabel = (value: number) => value.toLocaleString('nb-NO', { maximumFractionDigits: 20 });
const weightLabel = (value: number) => `${numberLabel(value)} kg`;

function durationLabel(seconds: number) {
  const minutes = Math.floor(seconds / 60), remainder = seconds % 60;
  return minutes > 0 ? `${minutes} min${remainder > 0 ? ` ${remainder} sek` : ''}` : `${seconds} sek`;
}

function dropsetLabel(dropset: NonNullable<WorkoutExercise['dropset']>) {
  if ('steps' in dropset) {
    const steps = dropset.steps.map(step => [
      ...(step.weightKg === undefined ? [] : [weightLabel(step.weightKg)]),
      ...(step.repetitions === undefined ? [] : [`${step.repetitions} rep`]),
    ].join(' × ')).filter(Boolean);
    return `Dropsett (${dropset.steps.length} trinn)${steps.length ? `: ${steps.join('; ')}` : ''}`;
  }
  const values = [
    ...(dropset.drops === undefined ? [] : [`${dropset.drops} dropp`]),
    ...(dropset.repetitions === undefined ? [] : [`${dropset.repetitions} rep`]),
    ...(dropset.reductionPercent === undefined ? [] : [`${dropset.reductionPercent} % reduksjon`]),
  ];
  return `Dropsett${values.length ? `: ${values.join(', ')}` : ''}`;
}

/** Literal presentation only. Source strings never become numeric prescription fields. */
function sourceDoseLabel(description: string) {
  const facts: string[] = [];
  for (const line of description.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    if (separator < 1) continue;
    const label = line.slice(0, separator).trim(), value = line.slice(separator + 1).trim();
    if (!sourceDoseLabels.has(label) || !value) continue;
    // A source dose label must not carry a private link or catalogue identifier.
    if (/(?:https?:\/\/|www\.|[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12})/i.test(value)) continue;
    facts.push(`${label}: ${bounded(value, 64)}`);
  }
  return facts.length ? `Kilde: ${facts.join(' · ')}` : '';
}

function exerciseDetails(exercise: WorkoutExercise) {
  const values = [
    ...(exercise.sets === undefined ? [] : [`${exercise.sets} sett`]),
    ...(exercise.repetitions === undefined ? [] : [`${exercise.repetitions} rep`]),
    ...(exercise.repetitionMode === 'to_failure' ? ['Til utmattelse'] : []),
    ...(exercise.weightKg === undefined ? [] : [weightLabel(exercise.weightKg)]),
    ...(exercise.durationSeconds === undefined ? [] : [durationLabel(exercise.durationSeconds)]),
    ...(exercise.dropset === undefined ? [] : [dropsetLabel(exercise.dropset)]),
    sourceDoseLabel(exercise.description ?? ''),
  ].filter(Boolean);
  return bounded(values.join(' · '), 320);
}

/** Minimal list DTO in the same order as the current version's exercise display. */
export function buildWorkoutPreview(exercises: readonly WorkoutExercise[], exerciseOrder?: readonly number[]) {
  const count = exercises.length;
  const validOrder = exerciseOrder?.length === count && new Set(exerciseOrder).size === count && exerciseOrder.every(index => Number.isInteger(index) && index >= 0 && index < count);
  const order = validOrder ? exerciseOrder : Array.from({ length: count }, (_, index) => index);
  return {
    exerciseCount: count,
    exercisePreview: order.slice(0, 4).map(index => ({ name: bounded(exercises[index].name, 160), details: exerciseDetails(exercises[index]) })),
  };
}
