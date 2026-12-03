import { z } from "zod";

const programIdsSchema = z.array(z.string().uuid()).refine(ids=>new Set(ids).size===ids.length,{message:"Velg hvert treningsoppsett én gang."});
export const workoutProgramOrderSchema = z.object({
  programIds:programIdsSchema,
  expectedOrder:programIdsSchema,
  requestId:z.string().uuid(),
}).strict();
export type WorkoutProgramOrderInput = z.infer<typeof workoutProgramOrderSchema>;

/** Reorder visible groups while retaining hidden groups in their full-list slots. */
export function reorderVisiblePrograms(allIds:readonly string[],visibleIds:readonly string[],movedId:string,targetId:string):string[] {
  const visible=new Set(visibleIds),all=new Set(allIds);
  if(all.size!==allIds.length||visible.size!==visibleIds.length||visibleIds.some(id=>!all.has(id))||!visible.has(movedId)||!visible.has(targetId)||movedId===targetId)return [...allIds];
  const reordered=allIds.filter(id=>visible.has(id)),from=reordered.indexOf(movedId),to=reordered.indexOf(targetId);
  reordered.splice(from,1);
  reordered.splice(to,0,movedId);
  let index=0;
  return allIds.map(id=>visible.has(id)?reordered[index++]:id);
}
