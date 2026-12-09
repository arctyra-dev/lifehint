import {describe,expect,it} from 'vitest';
import {canonicalHealthHref,getHealthSection,healthSectionAnchor,healthSectionHref,healthSections} from '../src/lib/health-navigation';

describe('health preference navigation',()=>{
 it('lists the same six destinations in tab order and retains supplement deep links',()=>{
  expect(healthSections.map(section=>section.id)).toEqual(['conditions','events','medications','labs','goals','preferences']);
  expect(getHealthSection('medications')).toEqual({id:'medications',label:'Medisiner og tilskudd',tab:'regimens'});
  expect(healthSectionAnchor('medications')).toBe('health-regimens');
  expect(getHealthSection('supplements')).toMatchObject({id:'supplements',tab:'regimens'});
  expect(healthSectionAnchor('supplements')).toBe('health-supplements');
 });
 it('exposes one canonical preferences destination while retaining old subsection links',()=>{
  expect(healthSections.filter(section=>section.tab==='preferences')).toEqual([{id:'preferences',label:'Preferanser',tab:'preferences'}]);
  expect(getHealthSection('preferences')).toMatchObject({id:'preferences',tab:'preferences'});
  expect(healthSectionHref('preferences')).toBe('/health?section=preferences');
  for(const id of ['food','training'])expect(getHealthSection(id)).toMatchObject({id,tab:'preferences'});
 });
 it('canonicalizes old URLs while preserving the subsection, query context and explicit anchors',()=>{
  const old=new URL('https://example.test/health?section=food&context=synthetic');
  expect(canonicalHealthHref(old)).toBe('/health?section=preferences&context=synthetic#health-food');
  expect(old.searchParams.get('section')).toBe('food');
  expect(canonicalHealthHref(new URL('https://example.test/health?section=training#explicit-target'))).toBe('/health?section=preferences#explicit-target');
  expect(canonicalHealthHref(new URL('https://example.test/health?section=preferences'))).toBeNull();
 });
});
