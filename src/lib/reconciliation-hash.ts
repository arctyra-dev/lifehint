import { createHash } from 'node:crypto';

function stable(value:unknown):unknown{
  if(Array.isArray(value))return value.map(stable);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)]));
  return value;
}

/** Same canonical source-data fingerprint for reviewed writes and read projection. */
export const reconciliationDataHash=(value:unknown)=>createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
