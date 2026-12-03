import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
import type {WorkoutTemplate} from '../src/domain/workouts';
vi.mock('@/components/ui/dialog',()=>({Dialog:({children}:{children:React.ReactNode})=>children,DialogContent:({children}:{children:React.ReactNode})=>children,DialogHeader:({children}:{children:React.ReactNode})=>children,DialogTitle:({children}:{children:React.ReactNode})=>children,DialogDescription:({children}:{children:React.ReactNode})=>children,DialogFooter:({children}:{children:React.ReactNode})=>children}));
import {WorkoutEditor} from '../src/components/workout-editor';
import {WorkoutExecutionFields} from '../src/components/workout-execution-editor';
import {WorkoutPrescriptionSummary} from '../src/components/workout-prescription';
import {WorkoutExecutionFacts} from '../src/components/workout-execution-history';
import type {WorkoutExecution} from '../src/domain/workout-executions';
const template={id:'3144b77c-954c-439e-a035-6a602a611682',versionId:'db592ea9-69ea-47eb-9295-269d5652d7c4',versionNumber:2,name:'Syntetisk versjon',exercises:[{name:'Syntetisk eldre øvelse',description:'Behold gammel beskrivelse',weightKg:20.25,sets:3,repetitions:8}],archived:false,revision:4,createdAt:'2026-01-01T00:00:00Z',knownAt:'2026-01-01T00:00:00Z',executionCount:0} as WorkoutTemplate;
describe('training versions and independent performance',()=>{
 it('opens a new version with the exact selected prescription, including legacy exercises without registry identity',()=>{
  const html=renderToStaticMarkup(createElement(WorkoutEditor,{template,onClose:()=>{},onSaved:()=>{}}));
  for(const value of ['Ny versjon','Lagre ny versjon','Syntetisk versjon','Syntetisk eldre øvelse','Behold gammel beskrivelse','20,25 kg'])expect(html).toContain(value);
  expect(html).not.toContain('Etter lagring er navn og øvelser låst');
 });
 it('shows planned reference separately while actual values start empty',()=>{
  const html=renderToStaticMarkup(createElement(WorkoutExecutionFields,{template,values:[],onChange:()=>{}}));
  expect(html).toContain('Planlagt opplegg');expect(html).toContain('20,25 kg');expect(html).toContain('3 sett');
  expect(html).toContain('Øvelse 1: Utført vekt (kg)');
  expect(html).toMatch(/aria-label="Øvelse 1: Utført vekt \(kg\)"[^>]*value=""/);
  expect(html).not.toMatch(/<input[^>]*value="(?:20\.25|3|8)"/);
 });
 it('displays explicit zero and exact decimal ordinary weights',()=>{
  expect(renderToStaticMarkup(createElement(WorkoutPrescriptionSummary,{value:{weightKg:0}}))).toContain('0 kg');
  expect(renderToStaticMarkup(createElement(WorkoutPrescriptionSummary,{value:{weightKg:12.345}}))).toContain('12,345 kg');
 });
 it('associates historical recorded values with exact snapshot indices and its displayed order',()=>{
  const selected={...template,exercises:[...template.exercises,{name:'Syntetisk andre øvelse',description:'',weightKg:50}],exerciseOrder:[1,0]};
  const execution={exercises:[{exerciseIndex:0,weightKg:0},{exerciseIndex:1,repetitions:9}]} as WorkoutExecution;
  const html=renderToStaticMarkup(createElement(WorkoutExecutionFacts,{template:selected,execution}));
  expect(html.indexOf('Syntetisk andre øvelse')).toBeLessThan(html.indexOf('Syntetisk eldre øvelse'));
  expect(html).toContain('0 kg');expect(html).toContain('9 repetisjoner');
  expect(html).not.toContain('50 kg');expect(html).not.toContain('20,25 kg');
 });
 it('preserves recorded zero and leaves the other actual fields empty in correction fields',()=>{
  const html=renderToStaticMarkup(createElement(WorkoutExecutionFields,{template,values:[{exerciseIndex:0,weightKg:0}],onChange:()=>{}}));
  expect(html).toMatch(/aria-label="Øvelse 1: Utført vekt \(kg\)"[^>]*value="0"/);
  expect(html).toMatch(/aria-label="Øvelse 1: Utførte sett"[^>]*value=""/);
 });
});
