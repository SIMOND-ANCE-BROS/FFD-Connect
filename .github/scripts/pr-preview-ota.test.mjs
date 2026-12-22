/**
 * Tests de `pr-preview-ota.mjs` (node:test, sans dépendance) :
 *   node --test .github/scripts/pr-preview-ota.test.mjs
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertNoChannelServes,
  branchId,
  CHANNEL_PAGE_LIMIT,
  classifyFiles,
  COMMENT_MARKER,
  devClientQrUrl,
  parseEasJson,
  PREVIEW_LABEL,
  previewBranch,
  PROJECT_ID,
  renderComment,
} from './pr-preview-ota.mjs';

const CHANNELS = {
  currentPage: [
    {
      id: 'c1',
      name: 'production',
      branchMapping: JSON.stringify({
        version: 0,
        data: [{ branchId: 'b-prod', branchMappingLogic: 'true' }],
      }),
      updateBranches: [{ id: 'b-prod', name: 'production' }],
    },
    {
      id: 'c2',
      name: 'beta',
      branchMapping: JSON.stringify({
        version: 0,
        data: [{ branchId: 'b-beta', branchMappingLogic: 'true' }],
      }),
      updateBranches: [{ id: 'b-beta', name: 'beta' }],
    },
  ],
};

test('previewBranch: pr-<n> for a PR number only', () => {
  assert.equal(previewBranch(496), 'pr-496');
  assert.equal(previewBranch(' 12 '), 'pr-12');
  for (const bad of ['', '0', '-1', '12a', 'beta', 'production', '1;rm', '01', undefined]) {
    assert.throws(() => previewBranch(bad), /numéro de PR invalide/, String(bad));
  }
});

test('classifyFiles: client and native changes', () => {
  assert.deepEqual(classifyFiles(['apps/backend/src/main.ts', 'docs/x.md']), {
    client: false,
    native: false,
  });
  assert.deepEqual(classifyFiles(['apps/client/src/App.tsx']), { client: true, native: false });
  assert.deepEqual(classifyFiles(['packages/shared/src/index.ts']), {
    client: true,
    native: false,
  });
  assert.deepEqual(classifyFiles(['apps/client/app.config.js']), { client: true, native: true });
  assert.deepEqual(classifyFiles(['apps/client/plugins/withX.js', '']), {
    client: true,
    native: true,
  });
  // Lockfile alone: native (fingerprint) but no client source change.
  assert.deepEqual(classifyFiles(['pnpm-lock.yaml']), { client: false, native: true });
});

test('parseEasJson: skips the banner before the JSON', () => {
  assert.deepEqual(parseEasJson('★ eas-cli 24 is available\n[{"a":1}]\n'), [{ a: 1 }]);
  assert.throws(() => parseEasJson('nothing here'), /introuvable/);
});

test('assertNoChannelServes: passes when no channel serves the PR branch', () => {
  assert.doesNotThrow(() => assertNoChannelServes('pr-12', CHANNELS, 'b-pr12'));
  assert.doesNotThrow(() => assertNoChannelServes('pr-12', CHANNELS, null));
});

test('assertNoChannelServes: refuses a channel pointing at the PR branch (name or id)', () => {
  const byName = structuredClone(CHANNELS);
  byName.currentPage[1].updateBranches.push({ id: 'x', name: 'pr-12' });
  assert.throws(() => assertNoChannelServes('pr-12', byName), /sert la branche pr-12/);

  // Only in the branchMapping JSON string (rollout to the PR branch).
  const byId = structuredClone(CHANNELS);
  byId.currentPage[0].branchMapping = JSON.stringify({
    version: 0,
    data: [{ branchId: 'b-pr12', branchMappingLogic: { operand: 0.1 } }],
  });
  assert.throws(() => assertNoChannelServes('pr-12', byId, 'b-pr12'), /sert la branche/);
});

test('assertNoChannelServes: fails closed on an unreadable list', () => {
  assert.throws(() => assertNoChannelServes('pr-12', {}), /illisible/);
  assert.throws(() => assertNoChannelServes('pr-12', { error: 'unauthorized' }), /illisible/);
});

test('assertNoChannelServes: refuses a full page (list may be truncated)', () => {
  const full = {
    currentPage: Array.from({ length: CHANNEL_PAGE_LIMIT }, (_, i) => ({
      id: `c${i}`,
      name: i === 0 ? 'production' : `ch-${i}`,
    })),
  };
  assert.throws(() => assertNoChannelServes('pr-12', full), /tronquée/);
  full.currentPage.pop();
  assert.doesNotThrow(() => assertNoChannelServes('pr-12', full));
});

test('branchId: finds the id of the named branch', () => {
  assert.equal(branchId({ id: 'b1', name: 'pr-12', updates: [] }, 'pr-12'), 'b1');
  assert.equal(
    branchId({ app: { updateBranchByName: { id: 'b2', name: 'pr-12' } } }, 'pr-12'),
    'b2',
  );
  assert.equal(branchId({ id: 'b3', name: 'pr-13' }, 'pr-12'), null);
});

test('devClientQrUrl: development-client QR with the app scheme', () => {
  const url = new URL(devClientQrUrl('g-1'));
  assert.equal(url.origin + url.pathname, 'https://qr.expo.dev/development-client');
  assert.equal(url.searchParams.get('appScheme'), 'ffdconnect');
  assert.equal(url.searchParams.get('url'), `https://u.expo.dev/${PROJECT_ID}/group/g-1`);
});

test('renderComment: marker, branch, QR per group, runtimes, label hint', () => {
  const body = renderComment(
    [
      { platform: 'ios', group: 'g-1', runtimeVersion: 'aaaaaaaaaaaaaaaaaaaa' },
      { platform: 'android', group: 'g-1', runtimeVersion: 'bbbbbbbbbbbbbbbbbbbb' },
    ],
    { pr: '496', sha: '0123456789abcdef', native: false },
  );
  assert.ok(body.startsWith(COMMENT_MARKER));
  assert.match(body, /branche EAS `pr-496`/);
  assert.match(body, /Commit `0123456`/);
  assert.equal(body.match(/qr\.expo\.dev/g).length, 1);
  assert.match(body, /\| iOS \| `aaaaaaaaaaaa` \|/);
  assert.match(body, /\| Android \| `bbbbbbbbbbbb` \|/);
  assert.ok(body.includes(`\`${PREVIEW_LABEL}\``));
  assert.doesNotMatch(body, /WARNING/);
});

test('renderComment: native warning, and refuses an empty publication', () => {
  const body = renderComment([{ platform: 'ios', group: 'g', runtimeVersion: 'r' }], {
    pr: 1,
    sha: 'abc',
    native: true,
  });
  assert.match(body, /\[!WARNING\]/);
  assert.throws(() => renderComment([], { pr: 1, sha: 'a', native: false }), /aucune mise à jour/);
});
