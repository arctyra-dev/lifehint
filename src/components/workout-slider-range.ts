/** Local interaction ranges only; quantities and API limits are unchanged. */
export function workoutSliderLimits(initialMax:number,max:number):number[] {
  const limits=[Math.min(initialMax,max)];
  while(limits.at(-1)!<max)limits.push(Math.min(max,limits.at(-1)!*2));
  return limits;
}

export function workoutSliderMaximum(initialMax:number,max:number,value:number|undefined,requestedMax:number):number {
  return workoutSliderLimits(initialMax,max).find(limit=>limit>=Math.max(value??0,requestedMax))??max;
}
