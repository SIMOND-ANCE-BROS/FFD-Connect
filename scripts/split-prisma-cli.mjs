// Takes the Prisma CLI out of the deployed backend bundle (ADR-0025 phase 3).
// Run by the `deploy` stage of apps/backend/Dockerfile:
//
//   node scripts/split-prisma-cli.mjs <bundle dir> <migrate dir>
//
// 1. Copies the CLI and its dependency tree into <migrate dir>/node_modules:
//    the only thing the migration image runs.
// 2. Removes from the bundle every package that ONLY the CLI needs (about
//    230 MiB), so that the app image, pulled at every scale-from-zero wake,
//    no longer carries it.
//
// Why not a devDependency and `pnpm deploy --prod`: `prisma` and `typescript`
// are optional peers of @prisma/client. As soon as the workspace installs them,
// the lockfile binds them to the client and `--prod` ships them anyway. pnpm
// overrides cannot drop a peer.
//
// No dependency, and versions stay the ones of pnpm-lock.yaml: nothing is
// resolved again, directories are only copied or removed. Resolution follows
// Node's algorithm (nearest node_modules first) on a hoisted, symlink-free tree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = 'prisma';
// prisma.config.ts imports `dotenv/config`.
const MIGRATE_ROOTS = [CLI, 'dotenv'];
// Optional peers the generated client never loads at runtime.
const CLIENT = '@prisma/client';
const CLIENT_BUILD_PEERS = [CLI, 'typescript'];

const readManifest = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

/** Directory `name` resolves to from `fromDir`, or null when not installed. */
function resolvePackage(root, fromDir, name) {
  for (let dir = fromDir; ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(candidate, 'package.json'))) return candidate;
    if (dir === root) return null;
  }
}

/** Every package directory reachable from `names`, seen from the bundle root. */
function closure(root, names, { optionalPeers }) {
  const seen = new Set();
  const visit = (fromDir, name, required) => {
    const dir = resolvePackage(root, fromDir, name);
    if (!dir) {
      if (required) throw new Error(`${name} not found from ${fromDir}`);
      return;
    }
    if (seen.has(dir)) return;
    seen.add(dir);
    const manifest = readManifest(dir);
    const optional = manifest.optionalDependencies ?? {};
    for (const dep of Object.keys({ ...manifest.dependencies, ...optional })) {
      visit(dir, dep, !(dep in optional));
    }
    for (const peer of Object.keys(manifest.peerDependencies ?? {})) {
      if (manifest.peerDependenciesMeta?.[peer]?.optional && !optionalPeers) continue;
      if (manifest.name === CLIENT && CLIENT_BUILD_PEERS.includes(peer)) continue;
      visit(dir, peer, false);
    }
  };
  for (const name of names) visit(root, name, true);
  return seen;
}

/** Copies a package without the packages nested in its own node_modules. */
function copyPackage(from, to) {
  fs.cpSync(from, to, {
    recursive: true,
    filter: (source) => source !== path.join(from, 'node_modules'),
  });
}

export function splitPrismaCli(bundleDir, migrateDir) {
  const root = path.resolve(bundleDir);
  const target = path.resolve(migrateDir);
  const { dependencies = {}, optionalDependencies = {} } = readManifest(root);
  if (!(CLI in dependencies)) {
    throw new Error(`${CLI} is not a dependency of ${root}/package.json`);
  }

  const cli = closure(root, MIGRATE_ROOTS, { optionalPeers: false });
  // Optional peers count as used here: when in doubt, the app keeps a package.
  const app = closure(
    root,
    Object.keys({ ...dependencies, ...optionalDependencies }).filter((name) => name !== CLI),
    { optionalPeers: true },
  );
  if ([...app].some((dir) => path.relative(root, dir) === path.join('node_modules', CLI))) {
    throw new Error(`the app itself depends on ${CLI}: nothing can be split`);
  }

  for (const dir of cli) copyPackage(dir, path.join(target, path.relative(root, dir)));

  // Anything the CLI's tree reaches, optional peers included (typescript).
  const candidates = closure(root, [CLI], { optionalPeers: true });
  // A package nested under a kept one goes, a kept one nested under a removed
  // one cannot exist: only its parent's subtree resolves to it.
  const removed = [...candidates].filter(
    (dir) => ![...app].some((kept) => kept === dir || kept.startsWith(dir + path.sep)),
  );
  for (const dir of removed) fs.rmSync(dir, { recursive: true, force: true });
  removeDanglingBins(root);
  return { copied: cli.size, removed: removed.length };
}

/** node_modules/.bin holds links or shell shims to the packages just removed. */
function removeDanglingBins(root) {
  const bin = path.join(root, 'node_modules', '.bin');
  if (!fs.existsSync(bin)) return;
  for (const entry of fs.readdirSync(bin)) {
    const file = path.join(bin, entry);
    const target = fs.lstatSync(file).isSymbolicLink()
      ? path.resolve(bin, fs.readlinkSync(file))
      : /"\$basedir\/([^"]+)"\s+"\$@"/.exec(fs.readFileSync(file, 'utf8'))?.[1];
    if (target && !fs.existsSync(path.resolve(bin, target))) fs.rmSync(file);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [bundleDir, migrateDir] = process.argv.slice(2);
  if (!bundleDir || !migrateDir) {
    console.error('usage: node split-prisma-cli.mjs <bundle dir> <migrate dir>');
    process.exit(2);
  }
  const { copied, removed } = splitPrismaCli(bundleDir, migrateDir);
  console.log(
    `Prisma CLI: ${copied} packages copied to ${migrateDir}, ${removed} removed from the bundle`,
  );
}
