import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { splitPrismaCli } from './split-prisma-cli.mjs';

/** `{ 'node_modules/a': { dependencies: {...} } }` written as packages on disk. */
function bundle(packages) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'split-prisma-'));
  const root = path.join(base, 'out');
  for (const [dir, manifest] of Object.entries(packages)) {
    const full = path.join(root, dir);
    fs.mkdirSync(full, { recursive: true });
    const name = dir.split('node_modules/').pop() || 'backend';
    fs.writeFileSync(path.join(full, 'package.json'), JSON.stringify({ name, ...manifest }));
  }
  return { root, target: path.join(base, 'migrate') };
}
const has = (dir, name) => fs.existsSync(path.join(dir, 'node_modules', name, 'package.json'));

const base = {
  '': { dependencies: { prisma: '7', '@prisma/client': '7', dotenv: '1', pg: '8' } },
  'node_modules/prisma': { dependencies: { cliOnly: '1', shared: '2' } },
  'node_modules/@prisma/client': {
    peerDependencies: { prisma: '*', typescript: '*' },
    peerDependenciesMeta: { prisma: { optional: true }, typescript: { optional: true } },
  },
  'node_modules/dotenv': {},
  'node_modules/pg': { dependencies: { shared: '1' } },
  'node_modules/cliOnly': {
    peerDependencies: { typescript: '*' },
    peerDependenciesMeta: { typescript: { optional: true } },
  },
  'node_modules/typescript': {},
  'node_modules/shared': {},
};

test('moves the CLI and what only it needs, keeps what the app shares with it', () => {
  const { root, target } = bundle(base);
  splitPrismaCli(root, target);
  for (const name of ['prisma', 'cliOnly', 'typescript'])
    assert.equal(has(root, name), false, name);
  for (const name of ['@prisma/client', 'dotenv', 'pg', 'shared'])
    assert.equal(has(root, name), true, name);
  for (const name of ['prisma', 'cliOnly', 'shared', 'dotenv'])
    assert.equal(has(target, name), true, name);
  for (const name of ['typescript', 'pg', '@prisma/client'])
    assert.equal(has(target, name), false, name);
});

test('keeps each side on the version nested for it', () => {
  const { root, target } = bundle({
    ...base,
    'node_modules/prisma/node_modules/shared': { version: '2.0.0' },
  });
  splitPrismaCli(root, target);
  assert.equal(has(root, 'shared'), true);
  assert.equal(has(target, 'prisma/node_modules/shared'), true);
  assert.equal(has(target, 'shared'), false);
});

test('fails when a dependency of the CLI is missing', () => {
  const { 'node_modules/cliOnly': _missing, ...rest } = base;
  const { root, target } = bundle(rest);
  assert.throws(() => splitPrismaCli(root, target), /cliOnly not found/);
});

test('refuses to split when the app itself needs the CLI', () => {
  const { root, target } = bundle({
    ...base,
    'node_modules/pg': { dependencies: { prisma: '7' } },
  });
  assert.throws(() => splitPrismaCli(root, target), /depends on prisma/);
  assert.equal(has(root, 'prisma'), true);
});

test('drops the command links of the removed packages only', () => {
  const { root, target } = bundle(base);
  const bin = path.join(root, 'node_modules/.bin');
  fs.mkdirSync(bin);
  const shim = (to) => `#!/bin/sh\nexec node  "$basedir/${to}" "$@"\n`;
  fs.writeFileSync(path.join(bin, 'prisma'), shim('../prisma/package.json'));
  fs.writeFileSync(path.join(bin, 'pg'), shim('../pg/package.json'));
  fs.symlinkSync('../cliOnly/package.json', path.join(bin, 'cli-only'));
  splitPrismaCli(root, target);
  assert.deepEqual(fs.readdirSync(bin), ['pg']);
});
