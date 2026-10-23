import type { EntryKind } from "../contracts";
import { dateOffset,localClockTimestamp,localDayWindow } from "./policy";

export interface TimeWindow { startAt:string;endAt:string }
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
