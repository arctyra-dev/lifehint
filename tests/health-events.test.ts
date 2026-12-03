import { describe, expect, it } from 'vitest';
import { healthEventInputSchema, healthEventPatchSchema } from '../src/domain/health-events';

const input={type:'illness',title:'Syntetisk hendelse',startDate:'2026-02-01',notes:''};
describe('structured health event validation',()=>{
  it('defaults optional collections without interpreting an absent end date as ongoing',()=>{
    expect(healthEventInputSchema.parse(input)).toMatchObject({symptoms:[],factors:[],actions:[]});
    expect(healthEventInputSchema.parse(input).endDate).toBeUndefined();
  });
  it('validates calendar dates, ordering and revision',()=>{
    expect(healthEventInputSchema.safeParse({...input,startDate:'2026-02-30'}).success).toBe(false);
    expect(healthEventInputSchema.safeParse({...input,endDate:'2026-01-31'}).success).toBe(false);
    expect(healthEventPatchSchema.safeParse({...input,expectedRevision:0,requestId:crypto.randomUUID()}).success).toBe(false);
    expect(healthEventPatchSchema.safeParse({...input,expectedRevision:1,requestId:crypto.randomUUID()}).success).toBe(true);
  });
  it('preserves historical factor values and explicit action details without inferring doses',()=>{
    const factors=[{code:'synthetic',label:'Syntetisk faktor',value:false}];
    const actions=[{id:crypto.randomUUID(),title:'Oppgitt tiltak',details:'Brukerens egen tekst'}];
    expect(healthEventInputSchema.parse({...input,factors,actions})).toMatchObject({factors,actions});
  });
  it('rejects duplicate factor and symptom names/codes and action identities',()=>{
    const factor={code:'one',label:'Samme navn',value:true};
    expect(healthEventInputSchema.safeParse({...input,factors:[factor,{...factor,code:'two',label:'  SAMME NAVN  '}]}).success).toBe(false);
    expect(healthEventInputSchema.safeParse({...input,symptoms:[{code:'a',label:'Syntetisk'},{code:'b',label:'syntetisk'}]}).success).toBe(false);
    const action={id:crypto.randomUUID(),title:'Tiltak',details:''};
    expect(healthEventInputSchema.safeParse({...input,actions:[action,action]}).success).toBe(false);
  });
});
