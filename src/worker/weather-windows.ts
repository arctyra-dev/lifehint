import type { EntryKind } from "../contracts";
import { dateOffset,localClockTimestamp,localDayWindow } from "./policy";

export interface TimeWindow { startAt:string;endAt:string }
/** Fraction of the window's hourly slots with usable observations, independent of station/sample density. */
export function weatherTemporalCoverage(points:readonly {observedAt:string;coverage:number}[],window:TimeWindow):number {
  const start=Date.parse(window.startAt),end=Date.parse(window.endAt);
  if(!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return 0;
  const hour=3600000,occupied=new Set<number>();
  for(const point of points){
    const at=Date.parse(point.observedAt);
    if(!Number.isFinite(at)||at<start||at>=end||!Number.isFinite(point.coverage)||point.coverage<=0||point.coverage>1)continue;
    occupied.add(Math.floor((at-start)/hour));
  }
  let covered=0;
  for(const slot of occupied)covered+=Math.min(hour,end-(start+slot*hour));
  return Math.min(1,covered/(end-start));
}
/** A measured night qualifies a stay; a missing measurement requires the whole conservative night. */
export function stayWeatherWindow(date:string,kind:EntryKind,timeZone:string,stay:{startAt:string;endAt:string|null},sleep:TimeWindow|null):{window:TimeWindow;sleepWindow:TimeWindow|null}|null {
  const day=localDayWindow(date,timeZone);
  const conservative=kind==="night"?{startAt:localClockTimestamp(dateOffset(date,-1),timeZone,18),endAt:localClockTimestamp(date,timeZone,12)}:day;
  const measured=kind==="night"&&sleep&&Date.parse(sleep.endAt)>Date.parse(sleep.startAt)?sleep:null;
  const required=measured??conservative;
  const stayStart=Date.parse(stay.startAt),stayEnd=stay.endAt?Date.parse(stay.endAt):Infinity;
  if(!Number.isFinite(stayStart)||stayStart>Date.parse(required.startAt)||stayEnd<Date.parse(required.endAt))return null;
  // Preserve the confirmed evening/morning stay, rather than cutting it at D midnight.
  const envelope=measured?{startAt:new Date(Math.min(Date.parse(conservative.startAt),Date.parse(measured.startAt))).toISOString(),endAt:new Date(Math.max(Date.parse(conservative.endAt),Date.parse(measured.endAt))).toISOString()}:conservative;
  const startAt=new Date(Math.max(stayStart,Date.parse(envelope.startAt))).toISOString();
  const endAt=new Date(Math.min(stayEnd,Date.parse(envelope.endAt))).toISOString();
  return startAt<endAt?{window:{startAt,endAt},sleepWindow:measured}:null;
}

/** Daily display can describe each confirmed portion of a day without claiming a full-day stay. */
export function dayStayWeatherWindow(date:string,timeZone:string,stay:{startAt:string;endAt:string|null}):TimeWindow|null {
  const day=localDayWindow(date,timeZone),start=Math.max(Date.parse(day.startAt),Date.parse(stay.startAt)),end=Math.min(Date.parse(day.endAt),stay.endAt?Date.parse(stay.endAt):Infinity);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>start?{startAt:new Date(start).toISOString(),endAt:new Date(end).toISOString()}:null;
}
