import {snapshotInputHash} from './analysis';

type Row=Record<string,unknown>;
const object=(value:unknown):value is Row=>!!value&&typeof value==='object'&&!Array.isArray(value);

/** Keep identity identical to the private importer, including anonymous source rows. */
export function prototypeEntityIdentity(collection:string,row:Row):string{
 if((typeof row.id==='string'||typeof row.id==='number')&&String(row.id).trim())return String(row.id);
 if(collection==='illness_symptom'&&row.illness_id!==undefined&&row.symptom_id!==undefined&&typeof row.start_date==='string')return `${String(row.illness_id)}:${String(row.symptom_id)}:${row.start_date}`;
 return `unidentified:${snapshotInputHash([row])}`;
}

/** Remove only exact retired entities in the two documented export shapes.
 * Metadata, unknown wrappers and unrelated source evidence remain untouched. */
export function redactRetiredPrototypeEnvelope(raw:unknown,exclusiveIds:ReadonlySet<string>):unknown{
 if(!exclusiveIds.size||!object(raw)||raw.kind!=='prototype_export_envelope'||typeof raw.externalId!=='string'||!raw.externalId.endsWith(':envelope')||!object(raw.payload))return raw;
 const sourceId=raw.externalId.slice(0,-':envelope'.length);
 function collections(value:Row):Row{
  let changed=false;
  const result=Object.fromEntries(Object.entries(value).map(([collection,rows])=>{
   if(!Array.isArray(rows))return [collection,rows];
   const kept=rows.filter(row=>!object(row)||!exclusiveIds.has(`${sourceId}:${collection}:${prototypeEntityIdentity(collection,row)}`));
   if(kept.length===rows.length)return [collection,rows];
   changed=true;return [collection,kept];
  }));
  return changed?result:value;
 }
 const payload=raw.payload;
 let next:Row;
 if(Object.hasOwn(payload,'rows')){
  if(!Array.isArray(payload.rows))return raw;
  let changed=false;
  const rows=payload.rows.map(wrapper=>{
   if(!object(wrapper)||!object(wrapper.export))return wrapper;
   const filtered=collections(wrapper.export);if(filtered===wrapper.export)return wrapper;
   changed=true;return {...wrapper,export:filtered};
  });
  if(!changed)return raw;
  next={...payload,rows};
 }else next=collections(payload);
 return next===payload?raw:{...raw,payload:next};
}
