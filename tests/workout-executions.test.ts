import {describe,expect,it} from "vitest";
import * as executions from "../src/domain/workout-executions";

const base=()=>({versionId:crypto.randomUUID(),observedAt:"2026-10-25T01:30:00+02:00",timeZone:"Europe/Oslo",notes:"",exercises:[],activityId:null,requestId:crypto.randomUUID()});
describe("manual execution input",()=>{
  it("keeps unknown distinct from explicit zero and decimal actual values",()=>{
    expect(executions.workoutExecutionInputSchema).toBeDefined();
    expect(executions.workoutExecutionInputSchema.parse({...base(),exercises:[{exerciseIndex:0},{exerciseIndex:1,weightKg:0,sets:0,repetitions:0,durationSeconds:0},{exerciseIndex:2,weightKg:12.5}]}).exercises).toEqual([{exerciseIndex:0},{exerciseIndex:1,weightKg:0,sets:0,repetitions:0,durationSeconds:0},{exerciseIndex:2,weightKg:12.5}]);
  });
  it("rejects duplicate positions and client supplied identity",()=>{
    for(const exercises of [[{exerciseIndex:0},{exerciseIndex:0}],[{exerciseIndex:0,name:"Forged"}],[{exerciseIndex:0,exerciseId:crypto.randomUUID()}],[{exerciseIndex:-1}],[{exerciseIndex:0,weightKg:null}],[{exerciseIndex:0,weightKg:"12"}],[{exerciseIndex:0,weightKg:Infinity}],[{exerciseIndex:0,repetitions:5,repetitionMode:"to_failure"}]])expect(executions.workoutExecutionInputSchema.safeParse({...base(),exercises}).success).toBe(false);
  });
  it("requires an offset instant and a recognized IANA zone",()=>{
    for(const patch of [{observedAt:"2026-10-25T01:30"},{observedAt:"2026-10-25"},{timeZone:"Unknown/Zone"},{timeZone:"+02:00"}])expect(executions.workoutExecutionInputSchema.safeParse({...base(),...patch}).success).toBe(false);
    expect(executions.workoutExecutionInputSchema.parse(base()).observedAt).toBe("2026-10-25T01:30:00+02:00");
  });
  it("permits editing without changing the version and requires revision",()=>{
    const input={observedAt:"2026-10-25T01:30:00+02:00",timeZone:"Europe/Oslo",notes:"",exercises:[],activityId:null,requestId:crypto.randomUUID()};
    expect(executions.workoutExecutionUpdateSchema.safeParse(input).success).toBe(false);
    expect(executions.workoutExecutionUpdateSchema.parse({...input,expectedRevision:1})).not.toHaveProperty("versionId");
  });
});
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {WorkoutExecutionFields} from '../src/components/workout-execution-editor';
import type {WorkoutTemplate} from '../src/domain/workouts';

it('places format-relevant values first while preserving extra recorded values',()=>{
 const template={id:'synthetic',name:'Blandet',versionId:'synthetic',versionNumber:1,archived:false,revision:1,createdAt:'',knownAt:'',executionCount:0,format:{type:'intervals'},exercises:[{name:'Styrke',description:'',weightKg:10,repetitions:8},{name:'Hold',description:'',durationSeconds:30}]} satisfies WorkoutTemplate;
 const html=renderToStaticMarkup(createElement(WorkoutExecutionFields,{template,values:[{exerciseIndex:0,sets:3,durationSeconds:42},{exerciseIndex:1,weightKg:0}],onChange:()=>{}}));
 const strength=html.split('Øvelse 2: Hold')[0];
 expect(strength).toMatch(/Utført vekt \(kg\)[\s\S]*Utført varighet \(sekunder\)[\s\S]*value="42"[\s\S]*<details[\s\S]*Flere verdier[\s\S]*Utførte sett[\s\S]*value="3"/);
 expect(html).toContain('value="0"');
 expect(html).toContain('value=""');
});
it('puts interval duration ahead of additional values when the exercise has no individual prescription',()=>{
 const template={id:'synthetic',name:'Intervall',versionId:'synthetic',versionNumber:1,archived:false,revision:1,createdAt:'',knownAt:'',executionCount:0,format:{type:'intervals'},exercises:[{name:'Arbeid',description:''}]} satisfies WorkoutTemplate;
 const html=renderToStaticMarkup(createElement(WorkoutExecutionFields,{template,values:[],onChange:()=>{}}));
 const [primary,additional]=html.split('<details');
 expect(primary).toContain('Utført varighet (sekunder)');
 expect(additional).toContain('Utført vekt (kg)');
});
