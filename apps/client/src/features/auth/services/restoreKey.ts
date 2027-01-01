import {
  restoreKeyControllerOptions,
  restoreKeyControllerRegister,
} from "../../../api/generated";
import { refreshSession } from "../../../api/sessionRefresh";
import { getTokens } from "../../../api/tokenStore";
import { onSessionEnd } from "../../../services/sessionCleanup";
import { createLogger } from "../../../utils/logger";
import RestoreCredentials from "../../../../modules/restore-credentials";
import { forgetRestoreKeyInBackground } from "./refreshTokenRevocation";

const logger = createLogger("RestoreKey");

/**
 * Longest a session start or end waits for the key's deletion. The module
 * writes it down first: unfinished, it is done before the key's next use.
 */
const CLEAR_TIMEOUT_MS = 3_000;

/** The native module where the system supports it (Android 9+), else null. */
export const restoreCredentials = () =>
  RestoreCredentials?.isSupported ? RestoreCredentials : null;

/** Play services calls have no deadline of their own. */
export function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Timed out")), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Bumped by every deletion: a key made for the previous session is dropped. */
let generation = 0;
let inFlight: Promise<void> | null = null;
/** Asked again while one was under way, maybe for the next account. */
let askedAgain = false;

/**
 * This phone may have a key on the server. Not read from the local marker:
 * it misses a registration whose answer was lost.
 */
export const supportsRestoreKey = (): boolean => restoreCredentials() !== null;

/**
 * Gives the current session a restore key (#1557, ADR-0031), which Google
 * carries to the user's next Android phone to sign them in there. Call it
 * whenever a session is open: a no-op once the key exists. Silent and
 * best-effort: it never throws, and a failure is retried at the next launch.
 */
export function ensureRestoreKey(): Promise<void> {
  const native = restoreCredentials();
  if (!native || native.isRegistered()) return Promise.resolve();
  if (inFlight) {
    askedAgain = true;
    return inFlight;
  }
  const started = generation;
  askedAgain = false;
  inFlight = register(native, started)
    .catch((error: unknown) => {
      // No Play services, offline, switched off on the server (404)…
      logger.info("Restore key not created", error);
    })
    .finally(() => {
      inFlight = null;
      return askedAgain && generation !== started
        ? ensureRestoreKey()
        : undefined;
    });
  return inFlight;
}

/** The shared client never refreshes an expired session on an /auth route. */
async function registrationOptions(started: number) {
  const first = await restoreKeyControllerOptions();
  if (first.response?.status !== 401) return first.data;
  // Locked for a biometric unlock meanwhile: the tokens are still there, and
  // a refresh would mark the session as open again.
  if (generation !== started) return undefined;
  if (!(await refreshSession())) return undefined;
  return (await restoreKeyControllerOptions()).data;
}

async function register(
  native: NonNullable<ReturnType<typeof restoreCredentials>>,
  started: number,
): Promise<void> {
  const data = await registrationOptions(started);
  if (!data || generation !== started) return;

  const response = await native.create(data.options);
  // Read last: a refresh may have rotated the token meanwhile.
  const { refreshToken } = await getTokens();
  if (!refreshToken || generation !== started) return;

  const { error } = await restoreKeyControllerRegister({
    body: { refresh_token: refreshToken, response },
  });
  if (generation !== started) {
    // Signed out while the request was under way: it may have landed after
    // the logout's own removal.
    forgetRestoreKeyInBackground(refreshToken);
    return;
  }
  if (error) return;
  native.markRegistered();
  logger.info("Restore key registered");
}

/**
 * Deletes this phone's key: signed out here, a new phone must not sign back
 * in by itself. Never throws.
 */
export async function clearRestoreKey(): Promise<void> {
  generation += 1;
  const native = restoreCredentials();
  if (!native) return;
  try {
    await withDeadline(native.clear(), CLEAR_TIMEOUT_MS);
  } catch (error) {
    logger.info("Restore key deletion postponed", error);
  }
}

// Every end of a session, and every start (the previous one's key goes).
onSessionEnd(clearRestoreKey);
