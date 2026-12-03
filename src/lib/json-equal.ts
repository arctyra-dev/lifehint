/** JSON object property order is not meaningful; PostgreSQL JSONB may reorder it. */
export function jsonEqual(a:unknown,b:unknown):boolean{
  if(Object.is(a,b))return true;
  if(a===null||b===null||typeof a!=="object"||typeof b!=="object")return false;
  if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((value,index)=>jsonEqual(value,b[index]));
  const left=a as Record<string,unknown>,right=b as Record<string,unknown>,keys=Object.keys(left);
  return keys.length===Object.keys(right).length&&keys.every(key=>Object.hasOwn(right,key)&&jsonEqual(left[key],right[key]));
}
