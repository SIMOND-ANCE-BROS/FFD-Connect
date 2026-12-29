import { describe, expect, it } from 'vitest';
import { renderHome } from './prerender';

describe('pre-rendered home page', () => {
  const html = renderHome();

  it.each([
    // One line per tab of the preview, including the closed ones.
    'Le programme de chaque compétition',
    'Votre licence, même sans réseau',
    'La musique, danse par danse',
    'Les membres et les inscriptions du club',
    // Answers of the closed questions.
    'C’est un projet indépendant de Gabin Simond.',
    'Elle n’est pas encore publiée sur l’App Store',
    'Confidentialité',
  ])('holds « %s »', (text) => {
    expect(html).toContain(text);
  });

  it('leaves out the interactive preview, whose dates follow the visitor’s day', () => {
    expect(html).toMatch(/<div class="home-stage"><\/div>/);
    expect(html).not.toMatch(/<div class="home-stage"><[^/]/);
  });
});
