import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,it,expect,vi} from 'vitest';
import type {WorkoutProgram,WorkoutTemplateSummary} from '../src/domain/workouts';
vi.mock('next/navigation',()=>({usePathname:()=>'/training'}));
import {TrainingSubnavigation} from '../src/components/training-subnavigation';

const program:WorkoutProgram={id:'83b95fe2-83d6-4bb1-bd7f-0c5bb5018f0b',name:'Syntetisk oppsett',archived:false,revision:1,createdAt:'2026-01-01T00:00:00Z',knownAt:'2026-01-01T00:00:00Z'};
const session:WorkoutTemplateSummary={id:'3144b77c-954c-439e-a035-6a602a611682',versionId:'dd9d8fa4-350d-430a-ad69-3e035a6e3939',versionNumber:1,name:'Syntetisk økt',programId:program.id,archived:false,revision:1,createdAt:program.createdAt,knownAt:program.knownAt,executionCount:0};
function render(path:string,templates=[session],programs=[program]){return renderToStaticMarkup(createElement(TrainingSubnavigation,{path,templates,programs,loading:false,retry:()=>{}}));}
describe('owned training hierarchy',()=>{
 it('opens the current session setup and marks the exact location',()=>{
  const html=render(`/training/workouts/${session.id}`);
  expect(html).toContain('aria-expanded="true"');
  expect(html).toContain(`href="/training/programs/${program.id}"`);
  expect(html).toMatch(new RegExp(`<a(?=[^>]*href="/training/workouts/${session.id}")(?=[^>]*aria-current="page")[^>]*>`));
  expect(html).toContain('Økter i Syntetisk oppsett');
 });
 it('keeps ungrouped sessions accessible without inventing a program',()=>{
  const html=render(`/training/workouts/${session.id}`,[{...session,programId:null}],[]);
  expect(html).toContain('Uten oppsett');expect(html).toContain('aria-expanded="true"');expect(html).not.toContain('/training/programs/');
 });
 it('retains archived setup access and marks the exercise library',()=>{
  const html=render('/training/exercises',[session],[{...program,archived:true}]);
  expect(html).toContain('Arkivert');expect(html).toMatch(/<a(?=[^>]*href="\/training\/exercises")(?=[^>]*aria-current="page")[^>]*>/);expect(html).toContain('aria-expanded="false"');
 });
});
