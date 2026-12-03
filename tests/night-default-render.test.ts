import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {it,expect,vi,afterEach} from 'vitest';
import {EntryForm} from '../src/components/entry-form';
import type {DayView} from '../src/contracts';
vi.mock('../src/components/providers',()=>({useSession:()=>({session:{profile:{timeZone:'Europe/Oslo',defaultSleepingArrangement:'shared_bed'}}})}));
vi.mock('../src/components/text-capture',()=>({TextCapture:()=>null}));
afterEach(()=>vi.useRealTimers());
it('shows the synthetic preference as a clean new draft without an unsaved-changes warning',()=>{
 vi.useFakeTimers();vi.setSystemTime(new Date('2026-10-27T10:00:00Z'));
 const day:DayView={date:'2026-10-27',kind:'night',entry:null,metrics:[],activities:[],sleep:null,weather:null,events:[]};
 const html=renderToStaticMarkup(createElement(EntryForm,{day,places:[],onRefresh(){}}));
 expect(html).toContain('Delt seng');
 expect(html).not.toContain('Notat eller detaljer er ikke lagret ennå.');
});
