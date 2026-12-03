const sourceLabels = new Set(['Fokus i kilden', 'Kroppsdel', 'Sett', 'Repetisjoner fra', 'Repetisjoner til', 'Oppvarming', 'Dropsett (kildeverdi)']);

/** Presentation only: original text remains available, and no source value is converted. */
export function exercisePresentation(original: string) {
  const facts: {label: string; value: string}[] = [];
  const remaining: string[] = [];
  for (const line of original.split(/\r?\n/)) {
    const separator = line.indexOf(':');
    const label = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim();
    if (separator > 0 && sourceLabels.has(label) && value) facts.push({label, value});
    else remaining.push(line);
  }
  return {facts, description: facts.length ? remaining.join('\n') : original, original};
}

export function displayExerciseOrder(count: number, order?: readonly number[]) {
  if (order?.length === count && new Set(order).size === count && order.every(index => Number.isInteger(index) && index >= 0 && index < count)) return [...order];
  return Array.from({length: count}, (_, index) => index);
}

export function moveExercise(order: readonly number[], identity: number, to: number) {
  const from = order.indexOf(identity);
  const next = [...order];
  if (from < 0 || !Number.isInteger(to) || to < 0 || to >= next.length) return next;
  next.splice(from, 1);
  next.splice(to, 0, identity);
  return next;
}

export function exerciseDropTarget(bounds:readonly {identity:number;top:number;bottom:number}[],y:number,previous:number) {
  if(!bounds.length)return previous;
  if(y<bounds[0].top)return bounds[0].identity;
  if(y>bounds.at(-1)!.bottom)return bounds.at(-1)!.identity;
  return bounds.find(bound=>y>=bound.top&&y<=bound.bottom)?.identity??previous;
}
