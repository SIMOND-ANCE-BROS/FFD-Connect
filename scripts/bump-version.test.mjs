/**
 * Tests de `bump-version.mjs` (node:test, dépôt git temporaire) :
 *   pnpm version:bump:test
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { nextVersion } from './bump-version.mjs';

const SCRIPT = fileURLToPath(new URL('./bump-version.mjs', import.meta.url));
const FILES = [
  'apps/client/app.config.js',
  'apps/client/package.json',
  'package.json',
  '.release-please-manifest.json',
];

function repo(t, version) {
  const cwd = mkdtempSync(join(tmpdir(), 'bump-version-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, 'apps/client'), { recursive: true });
  const pkg = `{\n  "name": "x",\n  "version": "${version}",\n  "dependencies": { "y": "${version}" }\n}\n`;
  const contents = [
    `module.exports = {\n  version: "${version}", // x-release-please-version\n};\n`,
    pkg,
    pkg,
    `{\n  ".": "${version}"\n}\n`,
  ];
  FILES.forEach((file, i) => writeFileSync(join(cwd, file), contents[i]));
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
      { cwd, encoding: 'utf8' },
    );
  git('init', '-q');
  git('config', 'core.hooksPath', '/dev/null');
  git('add', '.');
  git('commit', '-qm', 'chore: start');
  return {
    git,
    commit: (message) => git('commit', '-q', '--allow-empty', '-m', message),
    run: (...args) => spawnSync('node', [SCRIPT, ...args], { cwd, encoding: 'utf8' }),
    read: (file) => readFileSync(join(cwd, file), 'utf8'),
  };
}

test('nextVersion', () => {
  assert.equal(nextVersion('0.9.3', 'minor'), '0.10.0');
  assert.equal(nextVersion('0.9.3', 'patch'), '0.9.4');
  assert.equal(nextVersion('0.9.3', '1.0.0'), '1.0.0');
  assert.throws(() => nextVersion('0.9.3', 'major'));
});

test('a new feature since the last beta raises the middle number, in every file', (t) => {
  const r = repo(t, '0.1.0');
  r.git('tag', 'beta-0.1.0-ios-36');
  r.commit('fix(client): a');
  r.commit('feat(client): b');
  assert.equal(r.run().status, 0);
  for (const file of FILES) assert.match(r.read(file), /"0\.2\.0"/, file);
  // Only the version field moves, not a dependency with the same number.
  assert.match(r.read('package.json'), /"y": "0\.1\.0"/);
});

test('fixes and internal features only raise the last number', (t) => {
  const r = repo(t, '0.1.0');
  r.git('tag', 'beta-0.1.0-ota-20270101-abcdef0');
  r.commit('fix(client): a');
  r.commit('feat(ci): b');
  r.run();
  assert.match(r.read('package.json'), /"version": "0\.1\.1"/);
});

test('a version not shipped yet is left alone', (t) => {
  const r = repo(t, '0.1.0');
  r.git('tag', 'beta-1.0.0-ios-35');
  r.git('tag', 'preview-0.1.0-ota-20270101-abcdef0');
  r.commit('feat(client): b');
  assert.equal(r.run().status, 0);
  assert.match(r.read('package.json'), /"version": "0\.1\.0"/);
});

test('--check refuses a version shipped from another commit only', (t) => {
  const r = repo(t, '0.1.0');
  assert.equal(r.run('--check').status, 0);
  // Same commit: second platform, resume, or forced rebuild.
  r.git('tag', 'beta-0.1.0-ios-36');
  assert.equal(r.run('--check').status, 0);
  r.commit('fix(client): a');
  const refused = r.run('--check');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /beta-0\.1\.0-ios-36/);
});
