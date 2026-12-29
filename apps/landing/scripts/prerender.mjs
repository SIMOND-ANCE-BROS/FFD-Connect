/* global process, console */
// Writes the home page's HTML into dist/index.html, so that it reads without
// JavaScript and before the script loads. Run after `vite build`.
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';

process.env.NODE_ENV = 'production';

const PLACEHOLDER = '<div id="root"></div>';
const landing = resolve(import.meta.dirname, '..');
const page = resolve(landing, 'dist/index.html');

const vite = await createServer({
  root: landing,
  mode: 'production',
  appType: 'custom',
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { renderHome } = await vite.ssrLoadModule('/src/prerender.tsx');
  const html = await readFile(page, 'utf8');
  if (!html.includes(PLACEHOLDER)) throw new Error(`${page}: no empty root to fill`);
  const home = renderHome();
  await writeFile(
    page,
    html.replace(PLACEHOLDER, () => `<div id="root">${home}</div>`),
  );
  console.log(`dist/index.html: home page pre-rendered (${home.length} characters)`);
} finally {
  await vite.close();
}
