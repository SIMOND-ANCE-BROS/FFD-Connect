import type {
  AsyncStorage,
  PersistedClient,
  Persister,
} from "@tanstack/react-query-persist-client";

import { getAccessToken } from "../api/tokenStore";
import { subjectOf, supportActorOf } from "../utils/jwtSubject";
import {
  currentSessionGeneration,
  isSameSession,
} from "../utils/sessionGeneration";

/** Tag of a copy written without a session. */
const NO_SESSION = "none";

/**
 * Identity a persisted cache copy belongs to (#914): the account of the
 * access token, plus the support access marker, so a support access never
 * shares its copy with the target account's own session. Unverified claims:
 * a local tag only.
 */
export function cacheIdentityOf(accessToken: string | undefined): string {
  const subject = subjectOf(accessToken);
  if (!subject) return NO_SESSION;
  const actor = supportActorOf(accessToken);
  return actor ? `user:${subject}|support:${actor}` : `user:${subject}`;
}

/** Identity of the current session. Same errors as getAccessToken. */
export async function readCacheIdentity(): Promise<string> {
  return cacheIdentityOf(await getAccessToken());
}

/**
 * Identity generation the in-memory cache belongs to (#914). The cache only
 * holds the current identity's data once it was purged after the last
 * identity change: until then, whatever it holds may be the previous
 * identity's, and nothing of it may be written under the new tag.
 *
 * Launch: the cache starts empty, owned by the launch generation.
 */
let cacheOwnerGeneration = currentSessionGeneration();

/** Counts the purges: a snapshot taken before the last one is outdated. */
let purgeCount = 0;
/** `purgeCount` when each snapshot was handed to the throttled persister. */
const snapshotPurge = new WeakMap<PersistedClient, number>();

/**
 * Records that the in-memory cache was just purged (clearQueryCache): it now
 * belongs to the current identity. A purge run INSIDE an identity change (odd
 * generation: login's `prepare`, #902) belongs to the identity being set, the
 * next (even) generation.
 */
export function markQueryCachePurged(): void {
  const generation = currentSessionGeneration();
  cacheOwnerGeneration = generation % 2 === 0 ? generation : generation + 1;
  purgeCount += 1;
}

/**
 * Storage and serializer for the throttled persister: a write runs up to one
 * throttle interval after its snapshot was taken, so one queued just before a
 * purge would land after it and put the previous identity's data back on the
 * disk (#935: account deleted from another device). Such a write is dropped.
 *
 * Checked in `setItem`, synchronously before the native write: between
 * `serialize` and `setItem` a purge can still slip in. The persister never
 * runs two writes at once, so one variable is enough to link them.
 */
export function purgeAwareWrites(storage: AsyncStorage<string>): {
  storage: AsyncStorage<string>;
  serialize: (client: PersistedClient) => string;
} {
  let writing: number | undefined;
  return {
    serialize: (client) => {
      writing = snapshotPurge.get(client);
      return JSON.stringify(client);
    },
    storage: {
      getItem: (key) => storage.getItem(key),
      setItem: async (key, value) => {
        if (writing !== purgeCount) return;
        await storage.setItem(key, value);
      },
      removeItem: (key) => storage.removeItem(key),
    },
  };
}

/**
 * Wraps a persister so the persisted copy is bound to the identity it belongs
 * to (#914).
 *
 * The cache is purged at every identity change, but after the token switch:
 * an app killed in between would restore the previous identity's copy into
 * the next session. Each copy is therefore tagged (in `buster`, React Query's
 * own "discard this copy" field) with the identity it was written under, and
 * a copy whose tag is not the current identity is dropped on restore.
 *
 * A copy is written only when its content belongs to the identity of its
 * tag: the cache was purged (markQueryCachePurged) since the last identity
 * change. Between the token switch and that purge, the cache still holds the
 * previous identity's data and every write is skipped — a write already
 * under way then carries the previous identity's data under the previous
 * identity's tag, dropped on restore under any other identity.
 *
 * The tag is read at write time, not once at mount: the provider outlives
 * logins and support access switches.
 *
 * - The identity is read once per identity generation, not on every write.
 * - A write is also skipped when the identity changed while it was read (the
 *   tag could be either identity) or when the store is unreadable (locked
 *   iPhone, #582): the next cache change writes again.
 * - A restore that cannot read the identity restores nothing (and keeps the
 *   copy: it may well be this account's).
 */
export function identityBoundPersister(
  inner: Persister,
  readIdentity: () => Promise<string> = readCacheIdentity,
): Persister {
  let memo: { generation: number; identity: Promise<string> } | null = null;

  /** Identity of `generation`, read once per generation. */
  const identityOf = (generation: number): Promise<string> => {
    if (memo?.generation !== generation) {
      const identity = readIdentity();
      const entry = { generation, identity };
      memo = entry;
      // A failed read is retried on the next call, not remembered.
      identity.catch(() => {
        if (memo === entry) memo = null;
      });
    }
    return memo.identity;
  };

  /** Identity of `generation` if it is still current, else undefined. */
  const settledIdentity = async (
    generation: number,
  ): Promise<string | undefined> => {
    if (!isSameSession(generation)) return undefined;
    let identity: string;
    try {
      identity = await identityOf(generation);
    } catch {
      return undefined;
    }
    return isSameSession(generation) ? identity : undefined;
  };

  return {
    persistClient: async (client: PersistedClient) => {
      // Checked when the snapshot is taken (this call), before any await:
      // a snapshot of a cache not yet purged for this identity is never
      // written, whatever happens next.
      const generation = currentSessionGeneration();
      if (cacheOwnerGeneration !== generation) return;
      const takenAt = purgeCount;
      const identity = await settledIdentity(generation);
      if (identity === undefined) return;
      const tagged = { ...client, buster: identity };
      snapshotPurge.set(tagged, takenAt);
      await inner.persistClient(tagged);
    },
    restoreClient: async () => {
      const stored = await inner.restoreClient();
      if (!stored) return undefined;
      const identity = await settledIdentity(currentSessionGeneration());
      if (identity === undefined) return undefined;
      if (stored.buster !== identity) {
        // Another identity's copy (or one written before #914): dropped.
        await inner.removeClient();
        return undefined;
      }
      // Tag checked: hand React Query the buster it expects (none set).
      return { ...stored, buster: "" };
    },
    removeClient: () => inner.removeClient(),
  };
}
