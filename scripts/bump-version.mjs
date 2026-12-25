#!/usr/bin/env node
/**
 * Version de l'app : règle dans docs/exploitation/numeros-de-version.md.
 *
 * Usage :
 *   node scripts/bump-version.mjs            calcule et écrit la version suivante
 *   node scripts/bump-version.mjs minor|patch|<x.y.z>   impose le changement
 *   node scripts/bump-version.mjs --check    échoue si la version du dépôt a déjà
 *                                            été livrée en bêta depuis un AUTRE commit
 *
 * Une version est « livrée » dès qu'un tag `beta-<version>-…` existe (build ou
 * OTA). Sans argument : rien à faire si la version du dépôt n'est pas livrée ;
 * sinon `minor` si une nouveauté visible (feat) est arrivée depuis la dernière
 * bêta, `patch` si ce ne sont que des corrections. Le premier chiffre n'est
 * jamais changé tout seul : 1.0.0 est la première sortie officielle.
 *
 * Modules intégrés seulement : eas-build.yml lance ce script sans pnpm install.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const APP_CONFIG = 'apps/client/app.config.js';
const JSON_VERSION = /("version": ")[^"]+(")/;

/** Tous les endroits qui portent la version, les mêmes que release-please. */
const FILES = [
  [APP_CONFIG, /(version: ")[^"]+(", \/\/ x-release-please-version)/],
  ['apps/client/package.json', JSON_VERSION],
  ['package.json', JSON_VERSION],
  ['.release-please-manifest.json', /("\.": ")[^"]+(")/],
];

export function nextVersion(current, change) {
  if (VERSION.test(change)) return change;
  const [major, minor, patch] = current.split('.').map(Number);
  if (change === 'minor') return `${major}.${minor + 1}.0`;
  if (change === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error(`minor, patch ou x.y.z attendu, reçu « ${change} »`);
}

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function lines(text) {
  return text ? text.split('\n') : [];
}

function readVersion() {
  const version = readFileSync(APP_CONFIG, 'utf8').match(
    /version: "([^"]+)", \/\/ x-release-please-version/,
  )?.[1];
  if (!version || !VERSION.test(version)) {
    throw new Error(`version introuvable dans ${APP_CONFIG} (annotation x-release-please-version)`);
  }
  return version;
}

function writeVersion(version) {
  for (const [file, pattern] of FILES) {
    const before = readFileSync(file, 'utf8');
    if (!pattern.test(before)) throw new Error(`version introuvable dans ${file}`);
    writeFileSync(file, before.replace(pattern, `$1${version}$2`));
  }
}

/** `minor` si le changelog bêta contient une nouveauté depuis `tag`, sinon `patch`. */
function changeSince(tag) {
  const generator = join(dirname(fileURLToPath(import.meta.url)), 'generate-changelog.mjs');
  const { sections } = JSON.parse(
    execFileSync('node', [generator, '--since', tag, '--format', 'json'], { encoding: 'utf8' }),
  );
  return sections.some(({ title }) => /Features|Breaking/.test(title)) ? 'minor' : 'patch';
}

function check(version) {
  const head = git('rev-parse', 'HEAD');
  const elsewhere = lines(git('tag', '-l', `beta-${version}-*`)).filter(
    (tag) => git('rev-list', '-n', '1', `refs/tags/${tag}`) !== head,
  );
  if (elsewhere.length > 0) {
    throw new Error(
      `la version ${version} a déjà été livrée (tag ${elsewhere[0]}). ` +
        'Lancer `pnpm version:bump` sur develop, fusionner, promouvoir sur staging, puis relancer.',
    );
  }
  console.log(`Version ${version} : jamais livrée depuis un autre commit.`);
}

function main(argument) {
  const current = readVersion();
  if (argument === '--check') {
    check(current);
    return;
  }
  let change = argument;
  if (!change) {
    if (lines(git('tag', '-l', `beta-${current}-*`)).length === 0) {
      console.log(`Version ${current} pas encore livrée : rien à changer.`);
      return;
    }
    change = changeSince(lines(git('tag', '-l', 'beta-*', '--sort=-creatordate'))[0]);
  }
  const next = nextVersion(current, change);
  writeVersion(next);
  console.log(`${current} → ${next}`);
}

// realpath : node résout les liens symboliques dans import.meta.url, pas dans argv.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv[2]);
  } catch (error) {
    // `::error::` : annotation GitHub Actions, lisible aussi en local.
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
