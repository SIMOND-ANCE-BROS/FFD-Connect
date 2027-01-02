/**
 * Refresh silencieux de la session.
 *
 * Quand l'access token (60 min) expire, une requête renvoie 401. Au lieu de
 * déconnecter l'utilisateur, on échange le refresh token (30 j) contre un
 * nouveau access token via POST /auth/refresh, puis on rejoue la requête. La
 * session ne se termine QUE si le refresh token lui-même est invalide/expiré
 * (401/403) ou à la déconnexion explicite — comportement "Instagram".
 *
 * Module autonome (pas d'import runtime d'AuthService — `import type` seulement —
 * ni du client HTTP intercepté) pour
 * éviter tout cycle d'import et toute récursion de refresh. Utilise un axios nu
 * (sans interceptor) pour appeler /auth/refresh.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import axios from "axios";

import { API_TIMEOUT_MS, BACKEND_URL } from "../config";
import {
  devicePreferencesOf,
  loggedOutConfigOf,
} from "../features/auth/services/accountData";
import type { AuthConfig } from "../features/auth/services/AuthService";
import { clearLicenseSnapshot } from "../features/license/utils/licenseSnapshot";
import { runSessionEndCleanups } from "../services/sessionCleanup";
import { useAuthStore } from "../stores/auth.store";
import { createLogger } from "../utils/logger";
import {
  IMPERSONATION_BACKUP_KEY,
  clearImpersonationBackupTokens,
  clearTokensIfRefreshIs,
  getTokens,
  setTokensIfRefreshIs,
  setUnreadableSessionHandler,
} from "./tokenStore";
import { isTokenStoreUnavailable } from "./tokenStoreErrors";

const AUTH_KEY = "auth_config";
const logger = createLogger("sessionRefresh");

interface RefreshResponse {
  access_token: string;
  refresh_token: string;
}

/** Marks the session as over in the preferences blob (AsyncStorage). */
async function markLoggedOut(): Promise<void> {
  const json = await AsyncStorage.getItem(AUTH_KEY);
  let prefs: Partial<AuthConfig> = {};
  if (json) {
    try {
      prefs = JSON.parse(json) as Partial<AuthConfig>;
    } catch {
      prefs = {};
    }
  }
  // A support access ended without stopImpersonation() or logout() (token
  // store unreadable): the preferences are still the impersonated account's,
  // and the admin's backup goes with the session. Only the device preferences
  // stay (#910): nothing of a third party, maybe a minor, remains on the
  // admin's device (#599).
  // Otherwise the account may still exist (ordinary expiry, revoked session):
  // keep exactly what a logout keeps, never its identity nor roles (#935).
  prefs =
    prefs.impersonating === true
      ? devicePreferencesOf(prefs)
      : loggedOutConfigOf(prefs);
  prefs.isLoggedIn = false;
  // A session end is never an impersonation any more.
  delete prefs.impersonating;
  delete prefs.impersonatedName;
  await AsyncStorage.setItem(AUTH_KEY, JSON.stringify(prefs));
}

/** Lets the UI reflect a session end. Best-effort. */
async function refreshAuthState(): Promise<void> {
  try {
    await useAuthStore.getState().refreshAuth();
  } catch {
    // best-effort
  }
}

/**
 * Session over without logout(): the admin's tokens set aside by an
 * impersonation go with it (#591, #598 review). Best-effort.
 */
async function endSessionState(): Promise<void> {
  await markLoggedOut();
  // The next account to sign in must not find this one's server cache (#879):
  // memory + persisted copy, as at a logout. Never throws.
  await runSessionEndCleanups();
  try {
    await Promise.all([
      AsyncStorage.removeItem(IMPERSONATION_BACKUP_KEY),
      clearImpersonationBackupTokens(),
    ]);
  } catch {
    // best-effort
  }
}

/** `code` of a refresh refused because the account was deleted (#935). */
const ACCOUNT_DELETED_CODE = "ACCOUNT_DELETED";

function isDeletedAccountRefusal(error: unknown): boolean {
  if (!axios.isAxiosError(error)) return false;
  const data: unknown = error.response?.data;
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { code?: unknown }).code === ACCOUNT_DELETED_CODE
  );
}

/** Receives the deleted account's last access token, if any. */
type DeletedAccountSessionHandler = (accessToken?: string) => Promise<void>;
let deletedAccountSessionHandler: DeletedAccountSessionHandler | null = null;

/**
 * Registered by AuthService (no runtime import of it here: import cycle).
 * Wipes a deleted account's local data once its tokens are gone: the same
 * wipe as on the device the deletion was made from (#933, #935). It must not
 * wait for the refresh in flight: it runs inside it.
 */
export function setDeletedAccountSessionHandler(
  handler: DeletedAccountSessionHandler | null,
): void {
  deletedAccountSessionHandler = handler;
}

// Le backend ROTE le refresh token à chaque appel (révoque l'ancien, en émet un
// nouveau). Deux refresh en parallèle se révoqueraient mutuellement → on
// sérialise via une seule promesse en vol partagée par tous les appelants.
let inFlight: Promise<string | null> | null = null;

async function performRefresh(): Promise<string | null> {
  let refreshToken: string | undefined;
  let authToken: string | undefined;
  try {
    ({ authToken, refreshToken } = await getTokens());
  } catch (error) {
    // Token store unreadable (locked iPhone, #582): the refresh token is still
    // there — keep the session, just give up this refresh.
    if (isTokenStoreUnavailable(error)) {
      logger.info("Token store unavailable — refresh skipped, session kept");
      return null;
    }
    throw error;
  }
  if (!refreshToken) return null;

  try {
    // axios nu (aucun interceptor) → pas de récursion sur le 401 de /auth/refresh.
    const res = await axios.post<RefreshResponse>(
      `${BACKEND_URL}/auth/refresh`,
      { refresh_token: refreshToken },
      {
        timeout: API_TIMEOUT_MS,
        // The last access token, expired or not: if the account was deleted,
        // the server says so (ACCOUNT_DELETED) instead of a generic 401
        // (#935). It authenticates nothing there.
        ...(authToken
          ? { headers: { Authorization: `Bearer ${authToken}` } }
          : {}),
      },
    );
    const { access_token, refresh_token } = res.data;
    // Compare-and-set: the session may have changed while the request was in
    // flight (impersonation switch, logout, new login). The rotated tokens
    // then belong to the previous session and must never land over the
    // current one (#598 review).
    const stored = await setTokensIfRefreshIs(refreshToken, {
      authToken: access_token,
      refreshToken: refresh_token,
    });
    if (!stored) {
      logger.info(
        "Session changed during the refresh — rotated tokens dropped",
      );
      return null;
    }
    // The preferences are left alone: a refresh still in flight when the user
    // locked the app (logout with biometrics keeps the tokens) must not open it
    // again (#1577). Login and biometric unlock say "signed in" themselves.
    return access_token;
  } catch (error) {
    const status = axios.isAxiosError(error)
      ? error.response?.status
      : undefined;

    // Seul un refresh token invalide/expiré/révoqué met fin à la session.
    if (status === 401 || status === 403) {
      // Compare-and-set too: a stale refresh answered 401 after a NEW login
      // (a cold start stretches the request) must not end the newer session.
      const cleared = await clearTokensIfRefreshIs(refreshToken);
      if (!cleared) {
        logger.info("Rejected refresh of a previous session — current kept");
        return null;
      }
      const handler = isDeletedAccountRefusal(error)
        ? deletedAccountSessionHandler
        : null;
      if (handler) {
        // Account deleted (from another device, or a deletion whose response
        // was lost): none of its data stays here, biometrics or not (#935).
        logger.warn("Account deleted — local data wiped");
        try {
          await handler(authToken);
        } catch (wipeError) {
          logger.error("Deleted account wipe failed", wipeError);
          // Never leave a "logged in" profile without tokens behind.
          await clearLicenseSnapshot();
          await endSessionState();
        }
        await refreshAuthState();
        return null;
      }
      logger.warn("Refresh token invalide/expiré — déconnexion");
      // Session over: the offline license snapshot (PII + signed QR) goes with
      // it, like on an explicit logout. Cleared explicitly here, then the
      // session-end registry runs (endSessionState, #879). The snapshot is
      // not in that registry: logout() also runs it when it only locks the
      // app for a biometric unlock, which keeps the snapshot for the same
      // user.
      await clearLicenseSnapshot();
      await endSessionState();
      // Notifie le store pour que l'UI reflète la déconnexion (au lieu de rester
      // "connectée" avec un token mort).
      await refreshAuthState();
      return null;
    }

    // Réseau / timeout / 5xx : NE PAS déconnecter (le refresh token est encore
    // valable). La requête courante échoue, mais la session est conservée et un
    // prochain essai (en ligne) refera le refresh.
    logger.warn("Échec transitoire du refresh — session conservée");
    return null;
  }
}

/**
 * Token store permanently unreadable in the foreground (not a locked iPhone:
 * Keystore unable to decrypt, entitlement error…). tokenStore has already
 * cleared the tokens; end the session visibly — same effects as a rejected
 * refresh token — instead of a user "logged in" with every screen empty.
 */
async function endUnreadableSession(): Promise<void> {
  logger.warn("Token store unreadable — session ended");
  await clearLicenseSnapshot();
  await endSessionState();
  await refreshAuthState();
}
setUnreadableSessionHandler(endUnreadableSession);

/**
 * Rafraîchit l'access token de façon silencieuse. Les appels concurrents
 * partagent la même requête en vol. Renvoie le nouvel access token, ou `null`
 * si la session n'a pas pu être rafraîchie.
 */
/**
 * Resolves once the refresh in flight, if any, has settled. The impersonation
 * switch waits for it so it backs up the admin's CURRENT refresh token, not
 * the one this refresh is rotating out.
 */
export async function waitForPendingRefresh(): Promise<void> {
  try {
    await inFlight;
  } catch {
    // its outcome is not ours to handle
  }
}

export function refreshSession(): Promise<string | null> {
  inFlight ??= performRefresh().finally(() => {
    inFlight = null;
  });
  return inFlight;
}
