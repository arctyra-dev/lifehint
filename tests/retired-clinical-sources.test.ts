import {describe,it,expect} from 'vitest';
import {prototypeEntityIdentity,redactRetiredPrototypeEnvelope} from '../src/domain/retired-clinical-sources';

describe('exact retired prototype envelope filtering with synthetic data',()=>{
 it('removes only matching collection, source and complete identity across documented wrappers',()=>{
  const removed={id:'synthetic-same',name:'Syntetisk utgått'},kept={id:'synthetic-keep',name:'Syntetisk beholdt'};
  const payload={boundary:'synthetic',rows:[{metadata:'keep',export:{profile:[removed,kept],symptom:[removed],unknownValue:'keep'}},{export:{profile:[removed,kept]}}]};
  const raw={kind:'prototype_export_envelope',externalId:'synthetic-source:envelope',payload};
  const filtered=redactRetiredPrototypeEnvelope(raw,new Set(['synthetic-source:profile:synthetic-same'])) as typeof raw;
  expect(filtered.payload.rows[0]).toEqual({metadata:'keep',export:{profile:[kept],symptom:[removed],unknownValue:'keep'}});
  expect(filtered.payload.rows[1].export.profile).toEqual([kept]);
  expect(filtered.payload.boundary).toBe('synthetic');
  expect(raw.payload.rows[0].export.profile).toEqual([removed,kept]);
  expect(redactRetiredPrototypeEnvelope(raw,new Set(['other-source:profile:synthetic-same']))).toBe(raw);
 });
 it('uses the importer numeric, compound and anonymous identities without guessing unsupported wrappers',()=>{
  const numeric={id:0},compound={illness_id:'synthetic-illness',symptom_id:'synthetic-symptom',start_date:'2026-01-01'},anonymous={name:'Syntetisk uten id'};
  expect(prototypeEntityIdentity('profile',numeric)).toBe('0');
  expect(prototypeEntityIdentity('illness_symptom',compound)).toBe('synthetic-illness:synthetic-symptom:2026-01-01');
  const keys=new Set([`synthetic-source:profile:0`,`synthetic-source:profile:${prototypeEntityIdentity('profile',anonymous)}`,`synthetic-source:illness_symptom:${prototypeEntityIdentity('illness_symptom',compound)}`]);
  const raw={kind:'prototype_export_envelope',externalId:'synthetic-source:envelope',payload:{profile:[numeric,anonymous,null],illness_symptom:[compound]}};
  expect(redactRetiredPrototypeEnvelope(raw,keys)).toEqual({...raw,payload:{profile:[null],illness_symptom:[]}});
  for(const payload of [{rows:[{other:{profile:[numeric]}}]},{rows:'unknown',profile:[numeric]},{other:{profile:[numeric]}}]){
   const unknown={...raw,payload};expect(redactRetiredPrototypeEnvelope(unknown,keys)).toBe(unknown);
  }
 });
});
