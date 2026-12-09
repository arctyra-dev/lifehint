import {describe,expect,it} from 'vitest';
import {labGroupCreateSchema,labGroupRenameSchema,labGroupOrderSchema,reorderLabGroups} from '../src/domain/lab-groups';
import {healthRecordInputSchema,mergeHealthRecordData} from '../src/domain/health-records';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003';
describe('explicit synthetic lab grouping',()=>{
 it('validates custom names and exact permutations without owner fields',()=>{
  expect(labGroupCreateSchema.parse({name:'  Min egendefinerte gruppe  ',requestId:a}).name).toBe('Min egendefinerte gruppe');
  for(const input of [{name:' ',requestId:a},{name:'Synthetic',requestId:a,userId:b},{name:'Synthetic'}])expect(labGroupCreateSchema.safeParse(input).success).toBe(false);
  expect(labGroupRenameSchema.safeParse({name:'Synthetic',requestId:a,expectedRevision:0}).success).toBe(false);
  expect(labGroupOrderSchema.safeParse({groupIds:[a,a],expectedOrder:[a,b],requestId:c}).success).toBe(false);
 });
 it('moves freely in both directions without mutating the baseline',()=>{
  const before=[a,b,c];expect(reorderLabGroups(before,c,a)).toEqual([c,a,b]);expect(reorderLabGroups(before,a,c)).toEqual([b,c,a]);expect(before).toEqual([a,b,c]);expect(reorderLabGroups(before,'missing',a)).toEqual(before);
 });
 it('reorders visible groups while retaining hidden groups at their exact positions',()=>{
  const before=['hidden-first',a,'hidden-middle',b,c,'hidden-last'];
  expect(reorderLabGroups(before,c,a,[a,b,c])).toEqual(['hidden-first',c,'hidden-middle',a,b,'hidden-last']);
  expect(reorderLabGroups(before,a,c,[a,b,c])).toEqual(['hidden-first',b,'hidden-middle',c,a,'hidden-last']);
  expect(reorderLabGroups(before,'hidden-middle',a,[a,b,c])).toEqual(before);
  expect(before).toEqual(['hidden-first',a,'hidden-middle',b,c,'hidden-last']);
 });
 it('accepts lab membership only as explicit metadata and preserves exact clinical JSON',()=>{
  const previous={value:'0,50',operator:'<',unit:'kU/L',source:{provider:'prototype',externalId:'synthetic'},details:{original:{synthetic:true}}};
  const input=healthRecordInputSchema.parse({kind:'lab',name:'Syntetisk prøve',labGroupId:a});
  expect(input).toMatchObject({labGroupId:a});expect(mergeHealthRecordData(previous,input)).toMatchObject(previous);expect(mergeHealthRecordData(previous,input)).not.toHaveProperty('labGroupId');
  expect(healthRecordInputSchema.parse({kind:'lab',name:'Syntetisk',labGroupId:null})).toMatchObject({labGroupId:null});
  expect(healthRecordInputSchema.safeParse({kind:'condition',name:'Syntetisk',labGroupId:a}).success).toBe(false);
 });
});
