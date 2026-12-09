import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProfileRecords } from "@/components/profile-records";
import type { ProfileView } from "@/contracts";

describe("synthetic health profile rendering", () => {
  const profile: ProfileView = { profile: { userId: "synthetic", displayName: "Syntetisk profil", timeZone: "Europe/Oslo", isDemo: true, aiConsent: false, autoLog: false, mfaEnabled: false }, conditions: [], regimens: [{ id: "legacy", kind: "regimen", name: "Syntetisk uavklart rutine", notes: "", source: { provider: "demo" } }], labResults: [], goals: [], preferences: [], archive: [{ id: "archive", kind: "archive", name: "Syntetisk treningsplan", notes: "", source: { provider: "demo" } }] };
  it("omits retired review content and the former review panel", () => {
    const html = renderToStaticMarkup(createElement(ProfileRecords, { profile }));
    expect(html).not.toContain("Opplysninger til gjennomgang");
    expect(html).not.toContain("Syntetisk uavklart rutine");
    expect(html).not.toContain("Syntetisk treningsplan");
    expect(html).not.toContain(">Arkiv</button>");
    expect(html).toContain("Medisiner og tilskudd");
    expect(html).not.toContain('Opplysninger om deg');expect(html).not.toContain('Legg til og rett opplysninger om helsen din.');
    for(const icon of ['heart-pulse','calendar-days','pill','flask-conical','target','sliders-horizontal'])expect(html).toContain(`lucide-${icon}`);
  });
  it("shows events only in their own selected tab", () => {
    const render=(section:string)=>renderToStaticMarkup(createElement(ProfileRecords,{profile,section,events:createElement('p',null,'Synthetic event content')}));
    expect(render('events')).toContain('Synthetic event content');
    expect(render('events')).toContain('id="health-events"');
    expect(render('conditions')).not.toContain('Synthetic event content');
  });
  it('keeps the goals heading static while goal categories remain independently collapsible',()=>{
    const html=renderToStaticMarkup(createElement(ProfileRecords,{profile,section:'goals'}));
    expect(html).toMatch(/<h2[^>]*>Mål<\/h2>/);expect(html).toContain('id="health-goals"');expect(html).toContain('Legg til mål');
    for(const title of ['Treningsmål','Kostholdsmål','Vektmål','Andre eller ikke kategorisert'])expect(html).toContain(title);
    expect((html.match(/data-section-disclosure/g)??[]).length).toBe(4);expect(html).toContain('0 mål');
  });
  it.each([
    ['conditions', 'conditions', 'Tilstander, allergier og begrensninger', 0],
    ['medications', 'regimens', 'Medisiner og tilskudd', 2],
    ['labs', 'labs', 'Prøvesvar og undersøkelser', 0],
    ['preferences', 'preferences', 'Preferanser', 2],
  ])('renders a fixed heading for the %s tab', (section, headingKey, title, disclosureCount) => {
    const html = renderToStaticMarkup(createElement(ProfileRecords, { profile, section }));
    expect(html).toContain(`aria-labelledby="health-${headingKey}-heading"`);
    expect(html).toContain(`<h2 id="health-${headingKey}-heading" tabindex="-1">${title}</h2>`);
    expect((html.match(/data-section-disclosure/g) ?? []).length).toBe(disclosureCount);
    expect((html.match(/data-section-disclosure[^>]*data-state="closed"/g) ?? []).length).toBe(disclosureCount);
  });
  it("does not show the generic legacy review label on visible cards",()=>{
    const html=renderToStaticMarkup(createElement(ProfileRecords,{profile:{...profile,conditions:[{id:'legacy-review',kind:'condition',name:'Synthetic existing condition',notes:'',needsReview:true,source:{provider:'prototype'}}]}}));
    expect(html).toContain('Synthetic existing condition');
    expect(html).not.toContain('Til gjennomgang');
  });
  it("shows type-specific facts without source/history or importing unknown source fields",()=>{
    const html=renderToStaticMarkup(createElement(ProfileRecords,{profile:{...profile,conditions:[{id:"condition",kind:"condition",name:"Syntetisk tilstand",notes:"Kort syntetisk beskrivelse",source:{provider:"demo",knownAt:"2026-10-01T12:00:00Z"},details:{severity:"Moderat",frequency:"Ved aktivitet",startedOn:"2026-02-01",stoppedOn:"2026-03-01",original:{severity:"old",unmapped:"Must stay private source detail"}}}]}}));
    for(const text of ["Alvorlighetsgrad","Moderat","Hyppighet","Ved aktivitet","Startdato","Sluttdato","Kort syntetisk beskrivelse"])expect(html).toContain(text);
    for(const text of ["Kilde og historikk","Must stay private source detail","Importert"])expect(html).not.toContain(text);
  });
  it("marks explicit legacy values unconfirmed and never restores canonically cleared facts",()=>{
    const legacy={id:"condition",kind:"condition",name:"Syntetisk",notes:"",source:{provider:"demo" as const},details:{original:{severity:"ambiguous source",started_on:"spring 2020",stopped_on:"unknown",frequency:"rare"}}};
    const render=(record:typeof legacy)=>renderToStaticMarkup(createElement(ProfileRecords,{profile:{...profile,conditions:[record]}}));
    const html=render(legacy);expect(html).toContain("ambiguous source");expect(html).toContain("spring 2020");expect(html).toContain("Ikke bekreftet");
    const cleared=render({...legacy,details:{...legacy.details,severity:null,startedOn:null,stoppedOn:null,frequency:null} as typeof legacy.details});
    for(const text of ["ambiguous source","spring 2020","rare"])expect(cleared).not.toContain(text);
  });
  it("hides only a trusted reviewed mapping projection, never arbitrary source metadata",()=>{
    const original={id:"raw",kind:"condition",name:"Syntetisk kildeopplysning",notes:"",source:{provider:"demo" as const},details:{reviewedSymptomMapping:{planId:"untrusted",kind:"definition"}}};
    const html=renderToStaticMarkup(createElement(ProfileRecords,{profile:{...profile,conditions:[original]}}));expect(html).toContain(original.name);
    const reviewed=renderToStaticMarkup(createElement(ProfileRecords,{profile:{...profile,conditions:[{...original,reviewedMapping:{kind:"symptom-definition",definitionId:"synthetic-definition"}}]}}));expect(reviewed).not.toContain(original.name);
  });
});
