#!/usr/bin/env node
/**
 * Logic of the per-PR preview OTA (eas-pr-preview.yml, #496), kept out of the
 * YAML so it can be tested (pr-preview-ota.test.mjs, node:test, builtins only).
 *
 * Usage (the workflow runs it with plain `node`, from the repository root):
 *   node .github/scripts/pr-preview-ota.mjs branch <pr-number>
 *       → prints the EAS branch name (`pr-<n>`), refuses anything else.
 *   node .github/scripts/pr-preview-ota.mjs files <files.txt>
 *       → prints `client=true|false` and `native=true|false` (GITHUB_OUTPUT lines).
 *   node .github/scripts/pr-preview-ota.mjs channels <branch> <channels.json> [<branch.json>]
 *       → exits 1 if any EAS channel serves that branch (guard: a PR bundle
 *         must never reach the beta, production or any other channel).
 *   node .github/scripts/pr-preview-ota.mjs comment <update.json> <pr> <sha> <native>
 *       → prints the Markdown of the PR comment.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Hidden marker of the single PR comment, updated on every publication. */
export const COMMENT_MARKER = '<!-- eas-pr-preview-ota -->';
/** Label that triggers a publication (decision of 2026-12-17: label only). */
export const PREVIEW_LABEL = 'ota-preview';
/** EAS project (apps/client/app.config.js → extra.eas.projectId) and URL scheme. */
export const PROJECT_ID = '1138b975-113e-4fac-a7c8-f82fd5eef296';
export const APP_SCHEME = 'ffdconnect';
/** Branches of the long-lived channels: a PR never publishes on them. */
export const PROTECTED_BRANCHES = ['production', 'beta', 'preview', 'development'];

/** Page size of `eas channel:list --limit` in the workflow (eas-cli's maximum). */
export const CHANNEL_PAGE_LIMIT = 25;

/** Paths whose change makes the client bundle differ (apps/client + the shared package it bundles). */
const CLIENT_PATTERN = /^(apps\/client\/|packages\/shared\/)/;
/**
 * Native paths: same list as the `gate` job of eas-build.yml (NATIVE_PATTERNS).
 * A PR touching them likely changes the fingerprint: no installed dev client
 * can open its OTA until one is rebuilt.
 */
const NATIVE_PATTERN =
  /^(apps\/client\/app\.config|apps\/client\/app\.json|apps\/client\/eas\.json|apps\/client\/package\.json|apps\/client\/\.easignore|apps\/client\/fingerprint\.config\.js|apps\/client\/openapi-ts\.config|apps\/client\/(ios|android|plugins|modules)\/|patches\/|pnpm-lock\.yaml)/;

/** `pr-<n>` for a positive PR number; throws on anything else. */
export function previewBranch(prNumber) {
  const raw = String(prNumber ?? '').trim();
  if (!/^[1-9][0-9]{0,6}$/.test(raw)) {
    throw new Error(`numéro de PR invalide : « ${raw} »`);
  }
  const branch = `pr-${raw}`;
  if (PROTECTED_BRANCHES.includes(branch)) {
    throw new Error(`branche EAS protégée : ${branch}`);
  }
  return branch;
}

/** Does the PR change the client bundle, and its native side? */
export function classifyFiles(files) {
  const list = files.map((f) => f.trim()).filter(Boolean);
  return {
    client: list.some((f) => CLIENT_PATTERN.test(f)),
    native: list.some((f) => NATIVE_PATTERN.test(f)),
  };
}

/** Parse eas-cli `--json` output, ignoring any banner printed before the JSON. */
export function parseEasJson(text) {
  const start = text.search(/^[[{]/m);
  if (start === -1) throw new Error('sortie JSON d’EAS introuvable');
  return JSON.parse(text.slice(start));
}

/** Every string value in a JSON tree (branchMapping is itself a JSON string: parsed too). */
function collectStrings(node, out = []) {
  if (typeof node === 'string') {
    out.push(node);
    if (/^\s*[[{]/.test(node)) {
      try {
        collectStrings(JSON.parse(node), out);
      } catch {
        // Not JSON: already kept as a plain string.
      }
    }
  } else if (Array.isArray(node)) {
    node.forEach((n) => collectStrings(n, out));
  } else if (node && typeof node === 'object') {
    Object.values(node).forEach((n) => collectStrings(n, out));
  }
  return out;
}

/** Id of the EAS branch named `branch` in `eas branch:view --json`, or null. */
export function branchId(branchView, branch) {
  let found = null;
  const walk = (node) => {
    if (found || !node || typeof node !== 'object') return;
    if (!Array.isArray(node) && node.name === branch && typeof node.id === 'string') {
      found = node.id;
      return;
    }
    Object.values(node).forEach(walk);
  };
  walk(branchView);
  return found;
}

/**
 * Throws unless the channel list is readable AND no channel serves `branch`
 * (by name, or by id once the branch exists). Fails closed: an unreadable list
 * is an error, never "no channel".
 */
export function assertNoChannelServes(branch, channelList, id = null) {
  // `eas channel:list --limit 25` reads one page (25 = eas-cli's maximum): a
  // full page may hide more channels, so it is a refusal, not a pass.
  const page = channelList?.currentPage;
  if (Array.isArray(page) && page.length >= CHANNEL_PAGE_LIMIT) {
    throw new Error(
      `${page.length} canaux EAS ou plus : liste peut-être tronquée (limite ${CHANNEL_PAGE_LIMIT}), publication refusée`,
    );
  }
  const strings = collectStrings(channelList);
  if (!strings.includes('production')) {
    throw new Error(
      'liste des canaux EAS illisible (canal production absent) : publication refusée',
    );
  }
  if (strings.includes(branch) || (id && strings.includes(id))) {
    throw new Error(
      `un canal EAS sert la branche ${branch} : publication refusée (une OTA de PR ne doit atteindre aucun canal)`,
    );
  }
}

/** QR code opening the update group in a development build (same URL as expo/expo-github-action). */
export function devClientQrUrl(groupId) {
  const url = new URL('https://qr.expo.dev/development-client');
  url.searchParams.append('appScheme', APP_SCHEME);
  url.searchParams.append('url', `https://u.expo.dev/${PROJECT_ID}/group/${groupId}`);
  return url.toString();
}

const PLATFORM_NAMES = { ios: 'iOS', android: 'Android' };

/** Markdown of the single PR comment. */
export function renderComment(updates, { pr, sha, native }) {
  if (!Array.isArray(updates) || updates.length === 0) {
    throw new Error('aucune mise à jour dans la sortie d’eas update');
  }
  const branch = previewBranch(pr);
  const groups = [...new Set(updates.map((u) => u.group))];
  const rows = updates
    .map(
      (u) =>
        `| ${PLATFORM_NAMES[u.platform] ?? u.platform} | \`${String(u.runtimeVersion).slice(0, 12)}\` |`,
    )
    .join('\n');
  const qrs = groups
    .map(
      (g) =>
        `<a href="https://expo.dev/projects/${PROJECT_ID}/updates/${g}"><img src="${devClientQrUrl(g)}" width="200" alt="QR code de la mise à jour ${g}" /></a>\n\n` +
        `[Ouvrir la mise à jour sur expo.dev](https://expo.dev/projects/${PROJECT_ID}/updates/${g})`,
    )
    .join('\n\n');
  const nativeWarning = native
    ? '\n> [!WARNING]\n> Cette PR modifie la partie native (config, dépendances, plugins) : son empreinte diffère sans doute de celle du dev client installé, qui ne pourra pas ouvrir cette OTA. Il faut un nouveau dev client.\n'
    : '';
  return `${COMMENT_MARKER}
### 📱 OTA de prévisualisation

Commit \`${String(sha).slice(0, 7)}\`, branche EAS \`${branch}\`, API staging. À ouvrir avec le **dev client** (app « FFD Connect Dev ») : scanner le QR code avec l'appareil photo.

${qrs}

| Plateforme | Empreinte (runtime) |
| --- | --- |
${rows}
${nativeWarning}
Republier après de nouveaux commits : retirer puis remettre l'étiquette \`${PREVIEW_LABEL}\`. La branche EAS est supprimée quand l'étiquette est retirée ou la PR fermée.
`;
}

function main([cmd, ...args]) {
  switch (cmd) {
    case 'branch':
      process.stdout.write(`${previewBranch(args[0])}\n`);
      return;
    case 'files': {
      const { client, native } = classifyFiles(readFileSync(args[0], 'utf8').split('\n'));
      process.stdout.write(`client=${client}\nnative=${native}\n`);
      return;
    }
    case 'channels': {
      const [branch, channelsFile, branchFile] = args;
      previewBranch(branch.replace(/^pr-/, ''));
      const id = branchFile
        ? branchId(parseEasJson(readFileSync(branchFile, 'utf8')), branch)
        : null;
      assertNoChannelServes(branch, parseEasJson(readFileSync(channelsFile, 'utf8')), id);
      return;
    }
    case 'comment': {
      const [updateFile, pr, sha, native] = args;
      const updates = parseEasJson(readFileSync(updateFile, 'utf8'));
      process.stdout.write(renderComment(updates, { pr, sha, native: native === 'true' }));
      return;
    }
    default:
      throw new Error(`commande inconnue : ${cmd ?? '(aucune)'}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    main(process.argv.slice(2));
  } catch (err) {
    process.stderr.write(`::error::${err.message}\n`);
    process.exit(1);
  }
}
