import { describe,expect,it } from 'vitest';
import { makeLegacyWorkoutPlan,legacyWorkoutContent } from '../src/domain/legacy-workouts';
import { reconciliationDataHash } from '../src/lib/reconciliation-hash';

// Independent synthetic input, deliberately unrelated to any private program.
const original=(id:number,order:number)=>({id,week:8,session:6,session_order:order,session_focus:'Syntetisk fokus',body_part:'Syntetisk område',exercise_name:`Syntetisk øvelse ${id}`,set_count:0,rep_min:null,rep_max:7,duration_low_min:'ukjent kildeverdi',duration_high_min:null,length_meter:null,warm_up:false,drop:false,note:'Uavhengig syntetisk instruksjon'});
const local=(raw:ReturnType<typeof original>)=>({id:crypto.randomUUID(),revision:1,source_provider:'prototype',external_id:`synthetic:4_week_program:${raw.id}`,kind:'archive',manual_override:false,import_conflict:null,data:{name:raw.exercise_name,notes:raw.note,date:null,source:{provider:'prototype',externalId:`synthetic:4_week_program:${raw.id}`},details:{collection:'4_week_program',original:raw}}});
describe('explicit synthetic legacy workout grouping',()=>{
  it('uses only source order, preserves zero/unknown text and labels units without parsing',()=>{
    const remote=[original(908,9),original(902,3)],rows=remote.map(local),result=makeLegacyWorkoutPlan(crypto.randomUUID(),rows,remote);
    expect(result.plan.reviewed).toBe(false);expect(result.plan.templates).toHaveLength(1);expect(result.skipped).toHaveLength(0);
    const item=result.plan.templates[0];expect(item.content.name).toBe('Uke 8 – økt 6');expect(item.content.exercises.map(e=>e.name)).toEqual(['Syntetisk øvelse 902','Syntetisk øvelse 908']);
    expect(item.content.exercises[0].description).toContain('Sett: 0');expect(item.content.exercises[0].description).toContain('Repetisjoner til: 7');expect(item.content.exercises[0].description).not.toContain('Repetisjoner fra: 0');expect(item.content.exercises[0].description).toContain('Varighet fra (minutter, kildeverdi): ukjent kildeverdi');
    expect(item.sources.map(s=>s.recordId)).toEqual([rows[1].id,rows[0].id]);expect(item.contentHash).toBe(reconciliationDataHash(item.content));
    expect(legacyWorkoutContent(remote).name).toBe(item.content.name);
  });
  it('retains the entire group when order is repeated, a source is missing/changed, or corrections exist',()=>{
    for(const mode of ['duplicate','missing','changed','manual'] as const){const remote=[original(902,3),original(908,mode==='duplicate'?3:9)],rows=remote.map(local);if(mode==='missing')rows.pop();if(mode==='changed')rows[0].data.details.original.note='Changed independently';if(mode==='manual')rows[0].manual_override=true;const result=makeLegacyWorkoutPlan(crypto.randomUUID(),rows,remote);expect(result.plan.templates).toHaveLength(0);expect(result.skipped).toHaveLength(1);}
  });
});
