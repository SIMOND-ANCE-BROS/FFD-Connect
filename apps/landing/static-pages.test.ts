import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const pages = readdirSync(__dirname, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !['node_modules', 'dist'].includes(entry.name))
  .flatMap((entry) =>
    readdirSync(resolve(__dirname, entry.name))
      .filter((file) => file === 'index.html')
      .map((file) => `${entry.name}/${file}`),
  )
  .concat('index.html');

describe('static pages', () => {
  it('finds the pages', () => {
    expect(pages).toContain('consentement-parental/index.html');
    expect(pages).toContain('cgu/index.html');
  });

  // The fonts are served by the site: a call to Google would only hand it the
  // visitor's IP address (#1463).
  it.each(pages)('%s does not call Google Fonts', (page) => {
    const html = readFileSync(resolve(__dirname, page), 'utf8');
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
  });
});
