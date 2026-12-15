#!/usr/bin/env node
/**
 * Links packages/shared into the root node_modules as @ffd-connect/shared
 * (#1035), so that Node resolves a VALUE import of the package at runtime.
 *
 * Why by hand: `.npmrc` sets `symlink=false` (Metro, hoisted layout), and with
 * it pnpm puts no workspace package in node_modules at all — not even an
 * `injected` one. Turning `symlink` back on rebuilds the whole node_modules
 * tree the mobile build relies on, so this script adds the one link instead.
 *
 * Who needs it: the backend run from the repository (`nest start`, `node
 * dist/...`, tsx scripts, `tsc`). The production image does not: `pnpm deploy`
 * copies the package, with its `dist`, into the bundle. Metro and the client
 * Jest find the package on their own, Vite through an alias to its source.
 * See packages/shared/README.md.
 *
 * Idempotent; runs as the root `postinstall`. Leaves alone anything at the
 * link path that is not a symlink (a real copy installed by pnpm wins).
 */
import { lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const link = join(root, 'node_modules', '@ffd-connect', 'shared');
const target = relative(dirname(link), join(root, 'packages', 'shared'));

function currentLink() {
  try {
    const stat = lstatSync(link);
    return stat.isSymbolicLink() ? readlinkSync(link) : 'not-a-link';
  } catch {
    return null;
  }
}

const existing = currentLink();
if (existing === target || existing === 'not-a-link') {
  process.exit(0);
}
if (existing !== null) {
  rmSync(link);
}
mkdirSync(dirname(link), { recursive: true });
// "junction" is ignored outside Windows, where it avoids needing admin rights.
symlinkSync(target, link, 'junction');
console.log(`[shared] linked node_modules/@ffd-connect/shared -> ${target}`);
