import { z } from "zod";
import { validDate } from "../integrations/types";
import { dateOffset } from "./policy";

export interface GarminChain { anchorDate:string;from:string;through:string;timeZone:string;anchorAt:string;accountGeneration:number;connectionGeneration:number }
/** Anchor/window comes from a private immutable receipt, never from the current clock. */
export function garminCursor(chain:Pick<GarminChain,"anchorDate"|"from"|"through">,payload:Record<string,unknown>):{phase:"days";date:string}|{phase:"activities";start:number}{
  const from=validDate(chain.from),through=validDate(chain.through),anchor=validDate(chain.anchorDate);
  if(from<dateOffset(anchor,-89)||through>anchor||from>through||(payload.from!==undefined&&payload.from!==from)||(payload.through!==undefined&&payload.through!==through))throw new Error("INVALID_SYNC_WINDOW");
  const phase=payload.phase===undefined?"days":payload.phase;
  if(phase==="days"){
    if(payload.nextDate!==undefined&&typeof payload.nextDate!=="string")throw new Error("INVALID_SYNC_CURSOR");
    const date=validDate(typeof payload.nextDate==="string"?payload.nextDate:from);
    if(date<from||date>through)throw new Error("INVALID_SYNC_CURSOR");
    return {phase,date};
  }
  if(phase!=="activities")throw new Error("INVALID_SYNC_CURSOR");
  const parsed=z.number().int().min(0).max(99000).safeParse(payload.start===undefined?0:payload.start);
  if(!parsed.success||parsed.data%99!==0)throw new Error("INVALID_SYNC_CURSOR");
  return {phase,start:parsed.data};
}
