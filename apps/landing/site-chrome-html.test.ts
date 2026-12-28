import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { siteFooter, siteHeader } from './site-chrome-html';
import { SiteFooter, SiteHeader } from './src/components/site-chrome';

/** Label and destination of each link, wherever the page is served from. */
const links = (html: string) =>
  [...html.matchAll(/<a [^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, label]) => [
    label.replace(/<[^>]+>/g, '').trim(),
    href.replace(/^https:\/\/ffd\.gabin-simond\.fr/, '').replace(/^(?=#(?!contenu))/, '/'),
  ]);

describe('static header and footer', () => {
  it('have the same links as those of the home page', () => {
    // The mobile menu repeats the links of the header.
    const [header] = siteHeader('/').split('<details');
    expect(links(header)).toEqual(links(renderToStaticMarkup(createElement(SiteHeader))));
    expect(links(siteFooter('/'))).toEqual(links(renderToStaticMarkup(createElement(SiteFooter))));
  });

  it('mark the current page', () => {
    expect(siteHeader('/', { page: 'beta' })).toContain('href="/beta/" aria-current="page"');
    expect(siteFooter('/', 'cgu')).toContain('href="/cgu/" aria-current="page"');
    expect(siteFooter('/')).not.toContain('aria-current');
  });
});
