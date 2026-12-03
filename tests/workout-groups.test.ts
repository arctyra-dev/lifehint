import {describe,expect,it} from 'vitest';
import {groupWorkoutTemplates} from '../src/domain/workout-groups';
import type {WorkoutTemplateSummary,WorkoutProgram} from '../src/domain/workouts';
const program=(id:string,archived=false):WorkoutProgram=>({id,name:`Syntetisk ${id}`,archived,revision:1,createdAt:'2026-10-25T10:00:00Z',knownAt:'2026-10-25T10:00:00Z'});
const template=(id:string,programId:string|null,archived=false):WorkoutTemplateSummary=>({id,versionId:`synthetic-version-${id}`,versionNumber:1,name:`Syntetisk ${id}`,programId,archived,revision:1,createdAt:'2026-10-25T10:00:00Z',knownAt:'2026-10-25T10:00:00Z',executionCount:2});
describe('workout program visibility',()=>{
 it('archives a whole program without losing independently archived sessions or moving ungrouped sessions',()=>{
  const programs=[program('strength',true),program('kettlebell')];
  const templates=[template('a','strength'),template('b','strength',true),template('c','kettlebell'),template('d',null)];
  expect(groupWorkoutTemplates(templates,programs,true).map(g=>[g.program?.id,g.templates.map(t=>t.id)])).toEqual([['strength',['a','b']]]);
  expect(groupWorkoutTemplates(templates,programs,false).map(g=>[g.program?.id??null,g.templates.map(t=>t.id)])).toEqual([['kettlebell',['c']],[null,['d']]]);
  expect(templates[0].archived).toBe(false);
 });
 it('restores only individually active sessions and retains empty active programs for creation',()=>{
  const programs=[program('strength'),program('empty')],templates=[template('a','strength'),template('b','strength',true)];
  expect(groupWorkoutTemplates(templates,programs,false).map(g=>[g.program?.id,g.templates.map(t=>t.id)])).toEqual([['strength',['a']],['empty',[]]]);
  expect(groupWorkoutTemplates(templates,programs,true).map(g=>[g.program?.id,g.templates.map(t=>t.id)])).toEqual([['strength',['b']]]);
 });
 it('keeps pre-library sessions without membership in their own section',()=>{
  const legacy=template('legacy',null);delete legacy.programId;
  expect(groupWorkoutTemplates([legacy],[],false)[0]).toEqual({program:null,templates:[legacy]});
 });
});
