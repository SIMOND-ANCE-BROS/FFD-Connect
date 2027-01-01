import {
  restoreKeyControllerSession,
  restoreKeyControllerSessionOptions,
} from "../../../api/generated";
import { createClient } from "../../../api/generated/client";
import { getTokens } from "../../../api/tokenStore";
import { BACKEND_URL } from "../../../config";
import { runSessionEndCleanups } from "../../../services/sessionCleanup";
import { createLogger } from "../../../utils/logger";
import { clearLicenseSnapshot } from "../../license/utils/licenseSnapshot";
import { loggedOutConfigOf } from "./accountData";
import { AuthService, type LoginResponse } from "./AuthService";
import {
  clearRestoreKey,
  restoreCredentials,
  withDeadline,
} from "./restoreKey";

const logger = createLogger("SessionRestoration");

/** The server's RESTORE_KEY_RP_ID: the domain the keys are made for. */
const RP_ID = "ffd.gabin-simond.fr";

/** The phone answers by itself, from Play services. */
const PHONE_TIMEOUT_MS = 5_000;

/**
 * Longest the launch waits for the server, a cold start included (30-60 s):
 * past it the login screen opens, and the key is tried again next time.
 */
const SERVER_TIMEOUT_MS = 75_000;

/**
 * First launch on a new Android phone (#1557, ADR-0031): signs the user in
 * with the restore key Google carried over from the old one. Run before the
 * first screen. A phone without a key (every other launch without a session)
 * opens the login screen at once, without any request. Never throws.
 */
export async function restoreSessionAtLaunch(): Promise<void> {
  try {
    // Unreadable is not "no session" (#582): getTokens throws, nothing moves.
    const { authToken, refreshToken } = await getTokens();
    if (authToken || refreshToken) return;
    const config = await AuthService.getAuthConfig();
    if (config.isLoggedIn && config.isGuest) return;

    if (await restoreSession()) {
      logger.info("Session restored from the previous phone");
      return;
    }
    if (!config.isLoggedIn) return;
    // The preferences come back with a phone backup, the tokens never do:
    // "signed in" without a session would leave every screen empty.
    await clearLicenseSnapshot();
    await AuthService.saveAuthConfig(loggedOutConfigOf(config));
    await runSessionEndCleanups();
  } catch (error) {
    logger.info("Session not restored", error);
  }
}

async function restoreSession(): Promise<boolean> {
  const native = restoreCredentials();
  // A key made on this very phone: its session ended here.
  if (!native || native.isRegistered()) return false;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS);
  // No session yet: nothing of the shared client's interceptors applies.
  const request = {
    client: createClient({ baseUrl: BACKEND_URL }),
    signal: controller.signal,
  };
  try {
    // Asked to the phone first, with a challenge nobody will check: without a
    // key, the sleeping server is left alone.
    if (!(await sign(native, localOptions()))) return false;

    // Twice: the challenge is single-use and short-lived.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { data } = await restoreKeyControllerSessionOptions(request);
      if (!data) return false;
      const signed = await sign(native, data.options);
      if (!signed) return false;
      const answer = await restoreKeyControllerSession({
        ...request,
        body: { response: signed },
      });
      if (answer.data) {
        await AuthService.openSession(answer.data as LoginResponse);
        return true;
      }
      const status = answer.response?.status;
      // The old phone's session is over: this key will never serve again.
      if (status === 401) await clearRestoreKey();
      if (status !== 400) return false;
    }
    return false;
  } catch (error) {
    // Offline or too slow: the key stays for the next launch.
    logger.info("Restore key not used", error);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

const sign = (
  native: NonNullable<ReturnType<typeof restoreCredentials>>,
  options: string,
) => withDeadline(native.get(options), PHONE_TIMEOUT_MS);

/** 32 bytes in base64url. Not a secret: this signature goes nowhere. */
const localOptions = () =>
  JSON.stringify({
    challenge: "A".repeat(43),
    rpId: RP_ID,
    userVerification: "discouraged",
    allowCredentials: [],
  });
