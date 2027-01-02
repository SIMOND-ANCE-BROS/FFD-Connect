import {
  authControllerLogout,
  restoreKeyControllerForget,
} from "../../../api/generated";
import { createClient } from "../../../api/generated/client";
import { BACKEND_URL } from "../../../config";
import { rawFetch } from "../../../utils/backendWake";
import { createLogger } from "../../../utils/logger";

const logger = createLogger("RefreshTokenRevocation");

/**
 * Upper bound of the revocation request. Nothing ever waits for it (it is
 * fire-and-forget), so it only caps how long the request may stay open: long
 * enough to outlast a typical cold start of the scale-to-zero backend (30-60 s,
 * Azure holds the request while the app boots), so the revocation still lands
 * when the backend was asleep.
 */
export const REVOKE_TIMEOUT_MS = 60_000;

/**
 * Revokes on the server a refresh token this device is dropping (#942): a
 * full logout, or the previous session's token replaced by a new login.
 * Without it the token would stay usable for its whole lifetime (30 days) by
 * anyone holding a copy (device backup, extraction).
 *
 * Best-effort and fire-and-forget: returns at once and never throws, so a
 * logout neither waits for the server nor fails because of it. Sent through
 * the raw `fetch`, outside the wake wrapper (backendWake): no "waking the
 * server" overlay over the login screen and no wake-and-replay. A sleeping
 * backend is still started by Azure to answer it (one cold start per logout,
 * like the push unregistration that precedes it). Offline, or when the token
 * is already revoked or expired, it simply fails quietly; the token then
 * expires on its own.
 *
 * On a client of its own, without the shared client's interceptors: the
 * endpoint needs no access token, so none is attached (at a login it would
 * be the NEW account's, sent with the previous account's refresh token), a
 * locked token store cannot abort it, and no usage batch rides on it.
 */
export function revokeRefreshTokenInBackground(
  refreshToken: string | undefined,
): void {
  if (!refreshToken) return;
  sendInBackground("Refresh token revocation", (options) =>
    authControllerLogout({ body: { refresh_token: refreshToken }, ...options }),
  );
}

/**
 * Makes the server forget the session's restore key (#1557), for a logout
 * that keeps the session itself on the device (biometric lock). Same
 * best-effort request as above; a full logout does not need it, the key ends
 * with its session.
 */
export function forgetRestoreKeyInBackground(
  refreshToken: string | undefined,
): void {
  if (!refreshToken) return;
  sendInBackground("Restore key removal", (options) =>
    restoreKeyControllerForget({
      body: { refresh_token: refreshToken },
      ...options,
    }),
  );
}

function sendInBackground(
  label: string,
  send: (options: {
    signal: AbortSignal;
    client: ReturnType<typeof createClient>;
  }) => Promise<{ error?: unknown }>,
): void {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, REVOKE_TIMEOUT_MS);
  const done = () => clearTimeout(timer);
  try {
    void send({
      signal: controller.signal,
      client: createClient({ baseUrl: BACKEND_URL, fetch: rawFetch() }),
    })
      .then(({ error }) => {
        if (error) logger.warn(`${label} refused by the server`);
        else logger.info(`${label} done`);
      })
      .catch(() => {
        logger.warn(`${label} failed or timed out`);
      })
      .finally(done);
  } catch {
    done();
    logger.warn(`${label} could not be sent`);
  }
}
