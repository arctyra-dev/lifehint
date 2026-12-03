import { expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { ExerciseBrowser } from '../src/components/exercise-browser';

it('renders a keyboard-operable filter disclosure with its initial count', () => {
  const html = renderToStaticMarkup(createElement(ExerciseBrowser, {onInspect: () => {}, onCreate: () => {}}));
  expect(html).toContain('aria-expanded="false"');
  expect(html).toContain('Filtre (0)');
  expect(html).toContain('aria-controls=');
});
