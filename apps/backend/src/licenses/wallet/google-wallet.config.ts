import { createPrivateKey } from "crypto";

/**
 * Google Wallet configuration (#165), read from environment variables. The
 * service account key is never logged: every reason below names the variable,
 * never its value.
 */
export const GOOGLE_WALLET_ENV = {
  issuerId: "WALLET_GOOGLE_ISSUER_ID",
  serviceAccountJson: "WALLET_GOOGLE_SERVICE_ACCOUNT_JSON",
} as const;

const ISSUER_ID_PATTERN = /^\d{10,25}$/;

export interface GoogleWalletCredentials {
  issuerId: string;
  /** E-mail of the service account: issuer of every signed token. */
  clientEmail: string;
  /** PEM of its RSA private key. */
  privateKey: string;
}

export type GoogleWalletConfig =
  | { enabled: true; credentials: GoogleWalletCredentials }
  | {
      enabled: false;
      /** Safe to log: names variables, never their values. */
      reason: string;
      /** True when no variable at all is set (feature simply not set up). */
      notConfigured: boolean;
    };

function disabled(reason: string, notConfigured = false): GoogleWalletConfig {
  return { enabled: false, reason, notConfigured };
}

function parseServiceAccount(
  json: string,
): Pick<GoogleWalletCredentials, "clientEmail" | "privateKey"> | null {
  try {
    const parsed = JSON.parse(json) as {
      client_email?: unknown;
      private_key?: unknown;
    } | null;
    const clientEmail = parsed?.client_email;
    const privateKey = parsed?.private_key;
    if (typeof clientEmail !== "string" || !clientEmail) return null;
    if (typeof privateKey !== "string") return null;
    if (createPrivateKey(privateKey).asymmetricKeyType !== "rsa") return null;
    return { clientEmail, privateKey };
  } catch {
    return null;
  }
}

/**
 * Reads and validates the configuration. Never throws: an incomplete or
 * invalid configuration disables the feature (the backend still boots).
 */
export function loadGoogleWalletConfig(
  get: (key: string) => string | undefined,
): GoogleWalletConfig {
  const issuerId = get(GOOGLE_WALLET_ENV.issuerId)?.trim() ?? "";
  const json = get(GOOGLE_WALLET_ENV.serviceAccountJson)?.trim() ?? "";

  if (!issuerId && !json) return disabled("not configured", true);
  if (!issuerId) return disabled(`missing ${GOOGLE_WALLET_ENV.issuerId}`);
  if (!json) return disabled(`missing ${GOOGLE_WALLET_ENV.serviceAccountJson}`);
  if (!ISSUER_ID_PATTERN.test(issuerId)) {
    return disabled(`${GOOGLE_WALLET_ENV.issuerId} must be a numeric id`);
  }
  const account = parseServiceAccount(json);
  if (!account) {
    return disabled(
      `${GOOGLE_WALLET_ENV.serviceAccountJson} is not a valid service account key`,
    );
  }
  return { enabled: true, credentials: { issuerId, ...account } };
}
