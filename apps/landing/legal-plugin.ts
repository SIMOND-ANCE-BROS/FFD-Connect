import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { marked } from 'marked';
import type { Plugin } from 'vite';
import { siteFooter, siteHeader } from './site-chrome-html';

/**
 * Renders docs/legal/*.md into the legal pages at build time.
 *
 * These documents are published to satisfy a legal obligation (and Apple's
 * TestFlight requirement for a reachable privacy policy), so they must not
 * depend on JavaScript executing in the reader's browser. Hence static HTML
 * rather than a React route.
 *
 * The Markdown stays in docs/legal/, which the backend already cites as the
 * reference for retention periods — this site reads it, it never forks it.
 */

const LEGAL_DIR = resolve(__dirname, '..', '..', 'docs', 'legal');

const DOCS = {
  confidentialite: { file: 'politique-confidentialite.md', label: 'Confidentialité' },
  cgu: { file: 'cgu.md', label: 'CGU' },
  'mentions-legales': { file: 'mentions-legales.md', label: 'Mentions légales' },
  'suppression-compte': { file: 'suppression-compte.md', label: 'Suppression du compte' },
} as const;

type Slug = keyof typeof DOCS;

const isSlug = (value: string): value is Slug => value in DOCS;

function renderPage(slug: Slug, base: string): string {
  const markdown = readFileSync(resolve(LEGAL_DIR, DOCS[slug].file), 'utf8');
  // Links between the documents are relative in Markdown (./cgu.md); on the
  // site they are sibling directories.
  const body = marked
    .parse(markdown, { async: false })
    .replace(/href="\.\/politique-confidentialite\.md"/g, `href="${base}confidentialite/"`)
    .replace(/href="\.\/cgu\.md"/g, `href="${base}cgu/"`)
    .replace(/href="\.\/mentions-legales\.md"/g, `href="${base}mentions-legales/"`)
    .replace(/href="\.\/suppression-compte\.md"/g, `href="${base}suppression-compte/"`);

  const nav = (Object.keys(DOCS) as Slug[])
    .map((key) => {
      const current = key === slug ? ' aria-current="page"' : '';
      return `<a href="${base}${key}/"${current}>${DOCS[key].label}</a>`;
    })
    .join('\n          ');

  return `${siteHeader(base)}
    <div class="legal">
      <main id="contenu" tabindex="-1" class="legal__body">
        <nav class="legal__nav" aria-label="Documents légaux">
          ${nav}
        </nav>
        <article>
${body}
        </article>
      </main>
    </div>
    ${siteFooter(base, slug)}`;
}

export function legalPages(): Plugin {
  let base = '/';
  return {
    name: 'ffd-legal-pages',
    configResolved(config) {
      base = config.base;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const slug = ctx.path.split('/').filter(Boolean)[0] ?? '';
        if (slug === 'beta')
          return html
            .replace('<!--site-header-->', () =>
              siteHeader(base, {
                page: 'beta',
                skipLink: { href: '#installation', label: 'Aller à l’installation' },
              }),
            )
            .replace('<!--site-footer-->', () => siteFooter(base));
        if (!isSlug(slug)) return html;
        return html.replace('<!--legal-content-->', () => renderPage(slug, base));
      },
    },
  };
}
