import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect,it,vi} from 'vitest';
vi.mock('next/navigation',()=>({usePathname:()=>'/training'}));
vi.mock('@/hooks/use-resource',()=>({useResource:(path:string)=>({data:path==='workout-programs'?{programs:['a','b'].map(id=>({id,name:`Syntetisk ${id}`,archived:false,revision:1}))}:{templates:[]},loading:false,reload:()=>{}})}));
import {Workouts} from '../src/components/workouts';
import {TooltipProvider} from '../src/components/ui/tooltip';
it('offers a separate accessible grip per program in the overview only',()=>{
 const render=(programId?:string)=>renderToStaticMarkup(createElement(TooltipProvider,null,createElement(Workouts,{programId})));
 const html=render();for(const id of ['a','b'])expect(html).toContain(`aria-label="Flytt oppsett Syntetisk ${id}"`);
 expect(html).toContain('lucide-grip-vertical');expect(render('a')).not.toContain('aria-label="Flytt oppsett');
});
