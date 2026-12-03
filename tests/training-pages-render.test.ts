import { createElement } from 'react';
import { renderToStaticMarkup as renderMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {TooltipProvider} from '../src/components/ui/tooltip';
import {WorkoutExercises} from '../src/components/workout-detail';

describe('personal exercise guidance links', () => {
  it('shows a labeled external link without embedding or fetching the media', () => {
    const html = renderToStaticMarkup(createElement(WorkoutExercises, { exercises: [{ name: 'Syntetisk øvelse', description: '', guidanceUrl: 'https://www.youtube.com/watch?v=synthetic' }] }));
    expect(html).toContain('href="https://www.youtube.com/watch?v=synthetic"');
    expect(html).toContain('Åpne egen veiledning for Syntetisk øvelse');
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).not.toMatch(/<(iframe|video|img)\b/);
  });
  it('fails closed on invalid stored URLs and never changes the old text', () => {
    const html = renderToStaticMarkup(createElement(WorkoutExercises, { exercises: [{ name: 'Syntetisk eldre øvelse', description: 'Opprinnelig beskrivelse', guidanceUrl: 'javascript:alert(1)' }] }));
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('Åpne egen veiledning');
    expect(html).toContain('Opprinnelig beskrivelse');
  });
});

function renderToStaticMarkup(element:React.ReactNode){return renderMarkup(createElement(TooltipProvider,null,element));}
