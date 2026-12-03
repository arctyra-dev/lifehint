import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HealthSourceHistory } from '../src/components/health-source-history';
import type { ClinicalRecord } from '../src/contracts';
const record:ClinicalRecord={id:'synthetic-id',kind:'condition',name:'Syntetisk navn',notes:'Syntetisk notat',source:{provider:'demo',externalId:'secret-id'},details:{frequency:"Syntetisk tidligere hyppighet",original:{description:'Syntetisk ukjent\nhelsetekst',account_id:'secret-account',token:'secret-token',payload:{description:'secret-payload'}}}};
describe('health source history',()=>{
 it('shows allowed unmapped source text and version contents without identifiers or raw objects',()=>{
  const html=renderToStaticMarkup(createElement(HealthSourceHistory,{state:'ready',record,history:[{revision:1,knownAt:'2026-01-01T12:00:00Z',record}]}));
  expect(html).toContain('Syntetisk ukjent\nhelsetekst');expect(html).toContain('Versjon 1');expect(html).toContain('Syntetisk notat');expect(html).toContain('Syntetisk tidligere hyppighet');
  for(const secret of ['secret-id','secret-account','secret-token','secret-payload'])expect(html).not.toContain(secret);
  expect(html).toContain('Noen kildefelter er skjult');expect(html).toContain('href="/settings#dine-data"');expect(html).toContain('alle dine private data');expect(html).toContain('nylig innlogging');expect(html).toContain('<details');expect(html).not.toContain('<details open');
 });
 it('retains documented imported date and dose text exactly and shows only provider',()=>{
  const source={...record,details:{original:{dose_value:' 1/2–1 etter behov ',dose_unit:'syntetisk enhet',onset_date:'vår 2020?',start_date:'31. februar',recovery_date:'ukjent slutt',condition:'syntetisk tilstand',item:'syntetisk legemiddel',tag:'syntetisk merke',illness_type:'syntetisk type',sport:'syntetisk idrett',exercise_name:'syntetisk øvelse'}}};
  const html=renderToStaticMarkup(createElement(HealthSourceHistory,{state:'ready',record:source,history:[]}));
  for(const text of [' 1/2–1 etter behov ','syntetisk enhet','vår 2020?','31. februar','ukjent slutt','syntetisk tilstand','syntetisk legemiddel','syntetisk merke','syntetisk type','syntetisk idrett','syntetisk øvelse','demo'])expect(html).toContain(text);
  expect(html).not.toContain('secret-id');
 });
 it('distinguishes empty, loading and unavailable detail',()=>{
  const clean={...record,details:{}};
  expect(renderToStaticMarkup(createElement(HealthSourceHistory,{state:'ready',record:clean,history:[]}))).toContain('Ingen tilgjengelige kildefelter eller tidligere versjoner');
  expect(renderToStaticMarkup(createElement(HealthSourceHistory,{state:'loading'}))).toContain('Henter kilde og historikk');
  expect(renderToStaticMarkup(createElement(HealthSourceHistory,{state:'error'}))).toContain('Kilde og historikk kunne ikke hentes');
 });
});
