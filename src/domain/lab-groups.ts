import {z} from 'zod';
export interface LabResultGroup {id:string;name:string;position:number;revision:number;createdAt:string;knownAt:string}
const name=z.string().trim().min(1).max(200),requestId=z.string().uuid();
const ids=z.array(z.string().uuid()).max(1000).refine(values=>new Set(values).size===values.length,'Velg hver gruppe én gang.');
export const labGroupCreateSchema=z.object({name,requestId}).strict();
export const labGroupRenameSchema=z.object({name,expectedRevision:z.number().int().positive(),requestId}).strict();
export const labGroupOrderSchema=z.object({groupIds:ids,expectedOrder:ids,requestId}).strict();
export type LabGroupCreateInput=z.infer<typeof labGroupCreateSchema>;
export type LabGroupRenameInput=z.infer<typeof labGroupRenameSchema>;
export type LabGroupOrderInput=z.infer<typeof labGroupOrderSchema>;
export function reorderLabGroups(ids:readonly string[],moved:string,target:string,visibleIds:readonly string[]=ids):string[]{
 const visible=new Set(visibleIds),result=ids.filter(id=>visible.has(id)),from=result.indexOf(moved),to=result.indexOf(target);
 if(from<0||to<0||from===to)return [...ids];
 result.splice(from,1);result.splice(to,0,moved);
 let index=0;
 return ids.map(id=>visible.has(id)?result[index++]:id);
}
