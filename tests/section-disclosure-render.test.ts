import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {SectionDisclosure} from '../src/components/section-disclosure';

describe('accessible independent sections',()=>{
 it('keeps headings, actions and mounted draft content when collapsed',()=>{
  const html=renderToStaticMarkup(createElement(SectionDisclosure,{id:'synthetic-section',title:'Syntetisk seksjon',headingLevel:3,actions:createElement('button',null,'Legg til')},createElement('input',{defaultValue:'Synthetic draft'})));
  expect(html).toContain('id="synthetic-section"');expect(html).toContain('<h3');expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('aria-controls=');expect(html).toContain('hidden=""');expect(html).toContain('Synthetic draft');expect(html).toContain('Legg til');
 });
 it('can start expanded without making neighboring sections exclusive',()=>{
  const html=renderToStaticMarkup(createElement(SectionDisclosure,{title:'Syntetisk åpen',headingLevel:4,defaultOpen:true},'Syntetisk innhold'));
  expect(html).toContain('<h4');expect(html).toContain('aria-expanded="true"');expect(html).not.toContain('hidden=""');
 });
 it('describes closed content without appending the count to the heading name',()=>{
  const html=renderToStaticMarkup(createElement(SectionDisclosure,{title:'Syntetisk gruppe',summary:'3 opplysninger'},'Syntetisk innhold'));
  expect(html).toContain('3 opplysninger');expect(html).toContain('aria-describedby=');expect(html).toContain('aria-hidden="true"');
 });
});
