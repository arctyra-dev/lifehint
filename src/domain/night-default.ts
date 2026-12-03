import type {DayView,SleepingArrangement} from '../contracts';

/** A preference is a draft suggestion, never a backfill of observed history. */
export function initialNightArrangement(day:Pick<DayView,'kind'|'date'|'entry'>,preference:SleepingArrangement|null|undefined,today:string):SleepingArrangement|null{
 if(day.kind!=='night')return null;
 if(day.entry)return day.entry.sleepingArrangement??null;
 return day.date>=today?preference??null:null;
}
