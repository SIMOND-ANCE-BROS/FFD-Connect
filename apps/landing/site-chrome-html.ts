/**
 * Header and footer of the pages written as static HTML (beta, documentation,
 * legal documents), readable without JavaScript. The home page renders the same
 * ones with React: keep the links of `src/components/site-chrome.tsx` in step
 * (checked by site-chrome-html.test.ts).
 */
const REPOSITORY = 'https://github.com/SIMOND-ANCE-BROS/FFD-Connect';

const current = (active: boolean) => (active ? ' aria-current="page"' : '');

const brand = (base: string) =>
  `<a href="${base}" class="brand" aria-label="FFD Connect, accueil"><img src="${base}app-logo.png" width="36" height="36" alt="" /><span>FFD <b>Connect<span>.</span></b></span></a>`;

interface HeaderOptions {
  /** Path of the page, without the base: marks its link as the current one. */
  page?: string;
  skipLink?: { href: string; label: string };
}

export function siteHeader(
  base: string,
  { page, skipLink = { href: '#contenu', label: 'Aller au contenu' } }: HeaderOptions = {},
) {
  const links = `<a href="${base}#modules">L’application</a><a href="${base}#profils">Pour qui ?</a><a href="${base}#roadmap">Le projet</a><a href="${base}documentation/"${current(page === 'documentation')}>Documentation</a>`;
  const beta = `href="${base}beta/"${current(page === 'beta')}`;
  return `<a class="skip-link" href="${skipLink.href}">${skipLink.label}</a><header class="site-header"><div class="header-inner">${brand(base)}<nav class="desktop-navigation" aria-label="Navigation principale">${links}</nav><a class="header-cta" ${beta}>Rejoindre la bêta</a><details class="docs-mobile-menu"><summary aria-label="Menu"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 5h16M4 12h16M4 19h16" /></svg></summary><nav aria-label="Navigation mobile">${links}<a ${beta}>Rejoindre la bêta</a></nav></details></div></header>`;
}

const LEGAL_LINKS = [
  ['confidentialite', 'Confidentialité'],
  ['cgu', 'CGU'],
  ['mentions-legales', 'Mentions légales'],
  ['suppression-compte', 'Suppression du compte'],
] as const;

export function siteFooter(base: string, page?: string) {
  const legal = LEGAL_LINKS.map(
    ([slug, label]) => `<a href="${base}${slug}/"${current(page === slug)}>${label}</a>`,
  ).join('');
  return `<footer class="site-footer"><div class="section-width"><div class="footer-top">${brand(base)}<nav aria-label="Liens de pied de page"><a href="${base}documentation/">Documentation</a><a href="${REPOSITORY}" target="_blank" rel="noreferrer">GitHub</a><a href="${REPOSITORY}/issues" target="_blank" rel="noreferrer">Signaler un problème</a></nav></div><div class="footer-bottom"><p>© 2026 Gabin Simond · Projet indépendant, non affilié à la Fédération Française de Danse.</p><nav aria-label="Informations légales">${legal}</nav></div></div></footer>`;
}
