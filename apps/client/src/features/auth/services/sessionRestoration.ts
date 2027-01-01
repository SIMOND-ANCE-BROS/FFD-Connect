import {
  restoreKeyControllerSession,
  restoreKeyControllerSessionOptions,
} from "../../../api/generated";
import { createClient } from "../../../api/generated/client";
import { getTokens } from "../../../api/tokenStore";
import { BACKEND_URL } from "../../../config";
import { runSessionEndCleanups } from "../../../services/sessionCleanup";
import { rawFetch } from "../../../utils/backendWake";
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
    // An interrupted support access: its banner still gives the admin's
    // session back.
    if (config.impersonating) return;

    const outcome = await restoreSession();
    if (outcome === "restored") {
      logger.info("Session restored from the previous phone");
      return;
    }
    if (!config.isLoggedIn) return;
    // The preferences come back with a phone backup, the tokens never do:
    // "signed in" without a session would leave every screen empty.
    await clearLicenseSnapshot();
    await AuthService.saveAuthConfig(loggedOutConfigOf(config));
    // They delete the key too: not when it may still serve. The next login
    // runs them anyway.
    if (outcome === "none") await runSessionEndCleanups();
  } catch (error) {
    logger.info("Session not restored", error);
  }
}

/** "later": a key is there, but could not be used this time. */
type Outcome = "restored" | "none" | "later";

async function restoreSession(): Promise<Outcome> {
  const native = restoreCredentials();
  // A key made on this very phone: its session ended here.
  if (!native || native.isRegistered()) return "none";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SERVER_TIMEOUT_MS);
  // No session yet: nothing of the shared client's interceptors applies. Raw
  // fetch: the wake wrapper would outlast the deadline below.
  const request = {
    client: createClient({ baseUrl: BACKEND_URL, fetch: rawFetch() }),
    signal: controller.signal,
  };
  try {
    // Asked to the phone first, with a challenge nobody will check: without a
    // key, the sleeping server is left alone.
    if (!(await sign(native, localOptions()))) return "none";

    // Twice: the challenge is single-use and short-lived.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const { data } = await restoreKeyControllerSessionOptions(request);
      if (!data) return "later";
      const signed = await sign(native, data.options);
      if (!signed) return "none";
      const answer = await restoreKeyControllerSession({
        ...request,
        body: { response: signed },
      });
      if (answer.data) {
        await AuthService.openSession(answer.data as LoginResponse);
        return "restored";
      }
      const status = answer.response?.status;
      // The old phone's session is over: this key will never serve again.
      if (status === 401) {
        await clearRestoreKey();
        return "none";
      }
      if (status !== 400) return "later";
    }
    return "later";
  } catch (error) {
    // Offline or too slow: the key stays for the next launch.
    logger.info("Restore key not used", error);
    return "later";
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
