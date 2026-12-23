import type { AxiosRequestConfig } from "axios";

import { getSessionGeneration } from "../api/tokenStore";

declare module "axios" {
  interface AxiosRequestConfig {
    /**
     * Identity generation the request belongs to (#893). Stamped by the
     * services/api request interceptor on the first dispatch, or beforehand
     * by the caller with `sessionConfig` to bind it to the moment the action
     * started (#902). Kept on the config, so every retry/replay — which
     * re-sends that same config — carries it.
     */
    _sessionGeneration?: number;
    /**
     * Background refresh of content already on screen (#967): if the backend
     * sleeps, wake it without the blocking overlay.
     */
    _silentWake?: boolean;
  }
}

/**
 * Guards a server-cache write against an identity change (#892).
 *
 * The cache is cleared at every end of a session (logout, expired session,
 * either end of a support access), but a request already in flight still
 * settles afterwards. Its mutation callbacks (`onError` rollback, `onSuccess`
 * write, invalidation…) would then put the previous account's data back into
 * the emptied cache — and its persisted copy — for the next account to see.
 *
 * Usage: record `currentSessionGeneration()` when the work starts (in
 * `onMutate`, or before the request), then write only if
 * `isSameSession(recorded)`.
 */
export function currentSessionGeneration(): number {
  return getSessionGeneration();
}

/**
 * Whether the identity is still the one `startedIn` was recorded under. An
 * unknown generation (no context: `onMutate` threw) counts as changed, and so
 * does one recorded while an identity change was under way (odd, #902): the
 * token read at that moment may be the old one, none or the new one.
 */
export function isSameSession(startedIn: number | undefined): boolean {
  return (
    startedIn !== undefined &&
    startedIn % 2 === 0 &&
    startedIn === getSessionGeneration()
  );
}

/**
 * Axios request config binding a request to the identity generation an
 * action started under (#902): dispatched under any other identity — or while
 * one is being changed — services/api cancels it instead. No generation:
 * stamped on dispatch.
 */
export function sessionConfig(sessionGeneration?: number): AxiosRequestConfig {
  return sessionGeneration === undefined
    ? {}
    : { _sessionGeneration: sessionGeneration };
}
