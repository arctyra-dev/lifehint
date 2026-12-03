import {createElement} from 'react';
import {renderToStaticMarkup as renderMarkup} from 'react-dom/server';
import {describe,expect,it} from 'vitest';
import {TooltipProvider} from '../src/components/ui/tooltip';
import {WorkoutExercises} from '../src/components/workout-exercises';
import {exercisePresentation,displayExerciseOrder,moveExercise,exerciseDropTarget} from '../src/components/workout-exercises-presentation';

describe('workout exercise sequence presentation',()=>{
  it('keeps a small grip movement in a tall card after a short card in its original position',()=>{
    const bounds=[{identity:0,top:100,bottom:300},{identity:1,top:320,bottom:920},{identity:2,top:940,bottom:1140}];
    expect(exerciseDropTarget(bounds,363,1)).toBe(1);
    expect(exerciseDropTarget(bounds,970,1)).toBe(2);
    expect(exerciseDropTarget(bounds,310,0)).toBe(0);
    expect(exerciseDropTarget(bounds,80,2)).toBe(0);
  });
  it('uses complete unique original indices and falls back for incomplete or invalid permutations',()=>{
    expect(displayExerciseOrder(3,[2,0,1])).toEqual([2,0,1]);
    for(const order of [[0,1],[0,0,2],[0,1,3],[0,1,1.5]])expect(displayExerciseOrder(3,order)).toEqual([0,1,2]);
    expect(displayExerciseOrder(0,[])).toEqual([]);
  });
  it('moves identities without mutating the saved order, and leaves invalid moves alone',()=>{
    const order=[2,0,1];
    expect(moveExercise(order,2,2)).toEqual([0,1,2]);
    expect(order).toEqual([2,0,1]);
    expect(moveExercise(order,7,0)).toEqual(order);
    expect(moveExercise(order,2,-1)).toEqual(order);
  });
  it('only presents literal known source labels and preserves every original character',()=>{
    const source='Sett: 4\r\nRepetisjoner fra: 7\r\nRepetisjoner til: 9\r\nDropsett (kildeverdi): Ja\r\n  Fri tekst: behold dette  ';
    const result=exercisePresentation(source);
    expect(result.facts).toEqual([{label:'Sett',value:'4'},{label:'Repetisjoner fra',value:'7'},{label:'Repetisjoner til',value:'9'},{label:'Dropsett (kildeverdi)',value:'Ja'}]);
    expect(result.description).toBe('  Fri tekst: behold dette  ');
    expect(result.original).toBe(source);
    expect(exercisePresentation('En vanlig fritekst\nuten kildemønster').description).toBe('En vanlig fritekst\nuten kildemønster');
  });
  it('renders reordered cards with inline numbering and no reorder controls in readonly previews',()=>{
    const exercises=[{name:'Syntetisk knebøy',description:'Sett: 4\nRepetisjoner fra: 7'},{name:'Syntetisk roing',description:'Vanlig beskrivelse',repetitions:8}];
    const html=renderToStaticMarkup(createElement(WorkoutExercises,{exercises,exerciseOrder:[1,0]}));
    expect(html.indexOf('Syntetisk roing')).toBeLessThan(html.indexOf('Syntetisk knebøy'));
    expect(html).toContain('aria-label="Øvelser i rekkefølge"');
    expect(html).toContain('Opplysninger i kilden');
    expect(html).toContain('Original beskrivelse');
    expect(html).not.toContain('list-decimal');
    expect(html).not.toContain('Flytt Syntetisk');
    expect(html).toContain('8 repetisjoner');
  });
  it('names accessible reorder controls and disables them while saving',()=>{
    const changes:number[][]=[];
    const html=renderToStaticMarkup(createElement(WorkoutExercises,{exercises:[{name:'Test A',description:''},{name:'Test B',description:''}],onOrderChange:order=>changes.push(order),pending:true}));
    expect(html).toContain('aria-label="Flytt Test A"');
    expect(html).not.toContain('aria-label="Flytt Test B opp"');
    expect(html).not.toContain('eller bruk pilknappene');
    expect(html).toContain('disabled=""');
    expect(changes).toEqual([]);
  });
  it('places guidance before the grip and uses icons for prescription attributes',()=>{
    const html=renderToStaticMarkup(createElement(WorkoutExercises,{exercises:[{name:'Test A',description:'',exerciseId:'3144b77c-954c-439e-a035-6a602a611682',weightKg:0,sets:3,repetitions:8,durationSeconds:60},{name:'Test B',description:''}],onOrderChange:()=>{}}));
    expect(html.indexOf('Se veiledning for Test A')).toBeLessThan(html.indexOf('Flytt Test A'));
    for(const icon of ['lucide-dumbbell','lucide-layers','lucide-repeat-2','lucide-timer'])expect(html).toContain(icon);
    for(const fact of ['0 kg','3 sett','8 repetisjoner','1 min'])expect(html).toContain(fact);
  });
  it('never renders an unsafe guidance URL or embeds third-party content',()=>{
    const html=renderToStaticMarkup(createElement(WorkoutExercises,{exercises:[{name:'Test',description:'<script>unsafe</script>',guidanceUrl:'javascript:alert(1)'}]}));
    expect(html).not.toContain('href="javascript:');
    expect(html).not.toContain('<iframe');
    expect(html).toContain('&lt;script&gt;');
  });
});

function renderToStaticMarkup(element:React.ReactNode){return renderMarkup(createElement(TooltipProvider,null,element));}
