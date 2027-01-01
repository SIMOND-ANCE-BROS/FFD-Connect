/** Android restore keys (#1557, ADR-0031): configuration. */
export const RESTORE_KEY_ENV = {
  androidCerts: "RESTORE_KEY_ANDROID_CERTS",
  rpId: "RESTORE_KEY_RP_ID",
} as const;

/** A domain of ours, as WebAuthn asks for. Google Play never fetches it. */
const DEFAULT_RP_ID = "ffd.gabin-simond.fr";

export type RestoreKeyConfig =
  | { enabled: true; rpId: string; origins: string[] }
  | {
      enabled: false;
      /** Safe to log: names the variable, never its value. */
      reason: string;
      /** True when nothing is set (feature simply not set up). */
      notConfigured: boolean;
    };

/**
 * The `origin` Play services signs for an app: its signing certificate,
 * `android:apk-key-hash:<unpadded base64url SHA-256>`. The Play Console shows
 * the fingerprint as colon-separated hex. Null when it is not one.
 */
function originOf(fingerprint: string): string | null {
  const hex = fingerprint.replace(/:/g, "").trim();
  if (!/^[0-9a-f]{64}$/i.test(hex)) return null;
  return `android:apk-key-hash:${Buffer.from(hex, "hex").toString("base64url")}`;
}

/** Never throws: a missing or invalid value only disables the feature. */
export function loadRestoreKeyConfig(
  get: (key: string) => string | undefined,
): RestoreKeyConfig {
  const raw = get(RESTORE_KEY_ENV.androidCerts)?.trim();
  if (!raw) {
    return {
      enabled: false,
      reason: `${RESTORE_KEY_ENV.androidCerts} is not set`,
      notConfigured: true,
    };
  }
  const origins = raw
    .split(",")
    .filter((part) => part.trim())
    .map(originOf);
  if (origins.length === 0 || origins.includes(null)) {
    return {
      enabled: false,
      reason: `${RESTORE_KEY_ENV.androidCerts} is not a list of SHA-256 fingerprints`,
      notConfigured: false,
    };
  }
  return {
    enabled: true,
    rpId: get(RESTORE_KEY_ENV.rpId)?.trim() || DEFAULT_RP_ID,
    origins: origins as string[],
  };
}
