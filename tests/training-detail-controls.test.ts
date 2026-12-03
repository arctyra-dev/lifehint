import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('next/navigation',()=>({useRouter:()=>({push:()=>{}}),usePathname:()=>'/training/workouts/synthetic'}));
vi.mock('@/hooks/use-resource',()=>({useResource:(path:string|null)=>({data:path?.includes('/versions')?{versions:[],nextCursor:null}:path?.includes('/executions')?{executions:[],nextCursor:null}:{template:{id:'synthetic',name:'Syntetisk detalj',versionNumber:3,revision:3,exercises:[],archived:false,executionCount:0},activities:[],nextCursor:null},loading:false,reload:()=>{}}),formatDate:()=>''}));
import {WorkoutDetailPage} from '../src/components/workout-detail';
import {PageHeading} from '../src/components/common';
import {TooltipProvider} from '../src/components/ui/tooltip';
it('opens versions from the badge and offers archive only on the detail page',()=>{
 const html=renderToStaticMarkup(createElement(TooltipProvider,null,createElement(WorkoutDetailPage,{id:'synthetic'})));
 expect(html).toMatch(/<button(?=[^>]*aria-haspopup="menu")(?=[^>]*aria-label="Velg versjon")[^>]*>Versjon 3/);
 expect(html).not.toContain('role="combobox"');expect(html).not.toContain('aria-label="Øktversjoner"');
 expect(html).toContain('aria-label="Arkiver økt"');
});
it('places an independent title action beside the program heading',()=>{
 const html=renderToStaticMarkup(createElement(PageHeading,{title:'Syntetisk oppsett',titleAction:createElement('button',{'aria-label':'Endre navn'},'') } as React.ComponentProps<typeof PageHeading>));
 expect(html).toMatch(/<h1[^>]*>Syntetisk oppsett<\/h1><button aria-label="Endre navn"/);
});
it('offers a clear action to register an execution',()=>{
 const html=renderToStaticMarkup(createElement(TooltipProvider,null,createElement(WorkoutDetailPage,{id:'synthetic'})));
 expect(html).toContain('Registrer gjennomføring');
});
