import type { Metric,SourceRef } from "@/contracts";

const sourcePriority:Record<string,number>={manual:0,garmin:1,sheet:2,prototype:3,demo:4};
export function compareSource(a:{source:SourceRef},b:{source:SourceRef}){
  const priority=(sourcePriority[a.source.provider]??10)-(sourcePriority[b.source.provider]??10);
  if(priority)return priority;
  return (Date.parse(b.source.knownAt??b.source.importedAt??"")||0)-(Date.parse(a.source.knownAt??a.source.importedAt??"")||0);
}
/** Distinct units and semantic codes never get combined. Null does not override an observation. */
export function selectCanonicalMetrics<T extends Pick<Metric,"code"|"unit"|"value"|"source">>(metrics:readonly T[]):T[]{
  const selected=new Map<string,T>();
  for(const metric of [...metrics].sort(compareSource)){
    const key=JSON.stringify([metric.code,metric.unit]);const existing=selected.get(key);
    if(!existing||(existing.value===null&&metric.value!==null))selected.set(key,metric);
  }return [...selected.values()];
}
export function selectCanonicalSleep<T extends {source:SourceRef}>(sessions:readonly T[]):T|null{return [...sessions].sort(compareSource)[0]??null;}
/** Only confirmed, explicit duplicate groups can collapse activities. Similarity is not identity. */
export function selectCanonicalActivities<T extends {source:SourceRef;duplicateGroup?:string|null;duplicateOf?:string|null}>(activities:readonly T[]):T[]{
  const groups=new Set<string>();const selected:T[]=[];
  for(const activity of [...activities].sort(compareSource)){
    if(activity.duplicateOf)continue;
    if(activity.duplicateGroup){if(groups.has(activity.duplicateGroup))continue;groups.add(activity.duplicateGroup);}
    selected.push(activity);
  }return selected;
}
