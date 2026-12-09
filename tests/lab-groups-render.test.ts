import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {ProfileRecords} from '../src/components/profile-records';
import type {ProfileView} from '../src/contracts';
import {TooltipProvider} from '../src/components/ui/tooltip';
import {HealthRecordSummary} from '../src/components/health-record-editor';
describe('synthetic lab grouping rendering',()=>{
 it('shows lab group placement in a conflict comparison',()=>{
  const group={id:'synthetic-group',name:'Min nye gruppe',revision:1,position:0,createdAt:'2026-01-01T00:00:00Z',knownAt:'2026-01-01T00:00:00Z'};
  const html=renderToStaticMarkup(createElement(HealthRecordSummary,{record:{id:'synthetic-result',kind:'lab',name:'Syntetisk prøve',notes:'',source:{provider:'demo'},labGroupId:group.id},labGroups:[group]}));expect(html).toContain('Min nye gruppe');
 });
 it('renders custom groups and explicit ungrouped results with accessible sorting handles',()=>{
  const base={kind:'lab',notes:'',source:{provider:'demo' as const}};
  const profile:ProfileView={profile:{userId:'synthetic',displayName:'Synthetic',timeZone:'Europe/Oslo',isDemo:true,aiConsent:false,autoLog:false,mfaEnabled:false},conditions:[],regimens:[],goals:[],preferences:[],archive:[],labResults:[{...base,id:'lab-a',name:'Syntetisk IgE',labGroupId:'a',value:'0,50',unit:'kU/L',operator:'<'},{...base,id:'lab-b',name:'Syntetisk uklassifisert',labGroupId:null}],labGroups:[{id:'a',name:'Min egen gruppe',revision:1,position:0,createdAt:'2026-01-01T00:00:00Z',knownAt:'2026-01-01T00:00:00Z'},{id:'b',name:'En tom gruppe',revision:1,position:1,createdAt:'2026-01-01T00:00:00Z',knownAt:'2026-01-01T00:00:00Z'}]};
  const html=renderToStaticMarkup(createElement(TooltipProvider,null,createElement(ProfileRecords,{profile,section:'labs'})));
  for(const text of ['Min egen gruppe','Uten gruppe','Syntetisk uklassifisert','Syntetisk IgE','Opprett gruppe'])expect(html).toContain(text);
  expect(html).not.toContain('En tom gruppe');
  expect(html).not.toContain('Flytt gruppe Min egen gruppe');
  expect(html).toContain('data-section-disclosure');
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('<h4');
  const groupedOnly=renderToStaticMarkup(createElement(TooltipProvider,null,createElement(ProfileRecords,{profile:{...profile,labResults:[profile.labResults[0]]},section:'labs'})));
  expect(groupedOnly).not.toContain('Uten gruppe');
  expect(groupedOnly).not.toContain('Ingen prøvesvar i denne gruppen');
  expect(html).not.toContain('Opplysninger til gjennomgang');
 });
});
