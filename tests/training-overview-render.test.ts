import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it,vi} from 'vitest';
vi.mock('next/navigation',()=>({usePathname:()=>'/training'}));
vi.mock('@/hooks/use-resource',()=>({useResource:(path:string)=>({data:path==='workout-programs'?{programs:[{id:'program-a',name:'Syntetisk oppsett',archived:false,revision:1}]}:{templates:[{id:'workout-a',name:'Syntetisk oversiktsøkt',versionNumber:2,versionId:'version-b',programId:'program-a',revision:2,archived:false,executionCount:3,exerciseCount:6,exercisePreview:[{name:'Syntetisk knebøy',details:'3 sett · 8 repetisjoner · 20 kg'},{name:'Syntetisk kildeøvelse',details:'Kilde: Sett: 2 · Repetisjoner fra: 6'}]}]},loading:false,reload:()=>{}})}));
import {Workouts} from '../src/components/workouts';
import {TooltipProvider} from '../src/components/ui/tooltip';
const render=(programId?:string)=>renderToStaticMarkup(createElement(TooltipProvider,null,createElement(Workouts,{programId})));

describe('compact workout overview',()=>{
 it('shows a bounded exercise summary and removes the membership selector and separate open button',()=>{
  const html=render('program-a');
  expect(html).toContain('Syntetisk knebøy');expect(html).toContain('3 sett · 8 repetisjoner · 20 kg');
  expect(html).toContain('Kilde: Sett: 2');expect(html).toContain('4 flere øvelser');
  expect(html).not.toContain('role="combobox"');expect(html).not.toContain('Se øvelser og aktiviteter</a>');
 });
 it('uses a native card link and reserves workout archiving for the detail page',()=>{
  const html=render('program-a');
  expect(html).toMatch(/<a(?=[^>]*href="\/training\/workouts\/workout-a")(?=[^>]*class="[^"]*after:absolute)[^>]*>/);
  expect(html).not.toMatch(/<button[^>]*aria-label="Arkiver"/);
  expect(html).toMatch(/<button[^>]*aria-label="Arkiver oppsett"/);
  expect(html).not.toContain('Antall gjennomføringer inkluderer');
  expect(html).toMatch(/<button[^>]*aria-label="Endre navn"[^>]*>[\s\S]*?<\/button>/);
  expect(html).not.toContain('Endre navn</button>');
  expect(html).not.toMatch(/<button[^>]*>Arkiver(?: oppsett)?<\/button>/);
 });
 it('starts overview programs collapsed while keeping their explicit creation controls available',()=>{
  const html=render();
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('Vis økter i Syntetisk oppsett');
  expect(html).not.toContain('Syntetisk knebøy');
  expect(html).toContain('Ny økt i Syntetisk oppsett');
 });
 it('opens a dedicated program route and puts history below its workouts',()=>{
  const html=render('program-a');
  expect(html).toMatch(/<button(?=[^>]*aria-expanded="true")(?=[^>]*aria-controls=)[^>]*>/);
  expect(html.indexOf('Oppsettets versjonshistorikk')).toBeGreaterThan(html.indexOf('Syntetisk kildeøvelse'));
 });
});
