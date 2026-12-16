import type {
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
 * Wraps a persister so the persisted copy is bound to the identity it was
 * written under (#914).
 *
 * The cache is purged at every identity change, but after the token switch:
 * an app killed in between would restore the previous identity's copy into
 * the next session. Each copy is therefore tagged (in `buster`, React Query's
 * own "discard this copy" field) with the identity read when it is written,
 * and a copy whose tag is not the current identity is dropped on restore.
 *
 * The tag is read at write time, not once at mount: the provider outlives
 * logins and support access switches, and a tag fixed at launch would mark
 * the next account's copy with the previous identity.
 *
 * - The identity is read once per identity generation, not on every write.
 * - A write is skipped when the identity changed while it was read (the tag
 *   could be either identity) or when the store is unreadable (locked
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

  /** Identity of the current session, or undefined if not settled/readable. */
  const settledIdentity = async (): Promise<string | undefined> => {
    const generation = currentSessionGeneration();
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
      const identity = await settledIdentity();
      if (identity === undefined) return;
      await inner.persistClient({ ...client, buster: identity });
    },
    restoreClient: async () => {
      const stored = await inner.restoreClient();
      if (!stored) return undefined;
      const identity = await settledIdentity();
      if (identity === undefined) return undefined;
      if (stored.buster !== identity) {
        // Another identity's copy (or one written before #914): never shown.
        await inner.removeClient();
        return undefined;
      }
      // Tag checked: hand React Query the buster it expects (none set).
      return { ...stored, buster: "" };
    },
    removeClient: () => inner.removeClient(),
  };
}
