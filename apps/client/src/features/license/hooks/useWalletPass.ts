import { useCallback, useEffect, useRef, useState } from "react";
import { Linking, Platform } from "react-native";
import { useIsOnline } from "../../../hooks/useIsOnline";
import { analytics } from "../../../services/analytics";
import {
  WalletLinkError,
  LicenseApi,
  walletGenericError,
} from "../../../services/api/license-api";
import { createLogger } from "../../../utils/logger";
import type { LicenseUser } from "../components/LicenseCard";
import { computeLicenseExpiry } from "../utils/licenseExpiry";

const logger = createLogger("useWalletPass");

export interface WalletPassState {
  /** Right platform, server able to issue the pass, license with a future end date. */
  visible: boolean;
  /** No network (live NetInfo, or license served from the offline snapshot). */
  offline: boolean;
  loading: boolean;
  /** User-facing French message of the last failure, if any. */
  error: string | null;
}

export type WalletKind = "apple" | "google";

const WALLETS = {
  apple: {
    platform: "ios",
    isAvailable: (license: LicenseUser) => license.appleWalletAvailable,
    createUrl: () => LicenseApi.createAppleWalletPassUrl(),
    genericError: walletGenericError("Apple Wallet"),
  },
  google: {
    platform: "android",
    isAvailable: (license: LicenseUser) => license.googleWalletAvailable,
    createUrl: () => LicenseApi.createGoogleWalletPassUrl(),
    genericError: walletGenericError("Google Wallet"),
  },
} as const;

/**
 * Whether the "Add to … Wallet" button applies to this license (#163, #166).
 * An unknown end date counts as not valid: the server would refuse the pass.
 */
export function canAddLicenseToWallet(
  wallet: WalletKind,
  license: LicenseUser | null | undefined,
  platform: string = Platform.OS,
  now: Date = new Date(),
): boolean {
  if (!license || platform !== WALLETS[wallet].platform) return false;
  if (WALLETS[wallet].isAvailable(license) !== true) return false;
  if (!license.validUntilRaw) return false;
  const expiry = computeLicenseExpiry(license.validUntilRaw, now);
  return expiry.days !== null && expiry.status !== "expired";
}

/**
 * "Add to Apple / Google Wallet" flow (#163, #166), JS only: the app asks the
 * API for a link, then opens it: Safari shows the system Wallet sheet, Android
 * hands Google's page to the Wallet app. Backend wake-up (scale-to-zero) is
 * handled globally by `backendWake`: no retry here.
 */
export function useWalletPass(
  wallet: WalletKind,
  license: LicenseUser | null | undefined,
  options: { servedFromSnapshot: boolean },
): { state: WalletPassState; addToWallet: () => Promise<void> } {
  const isOnline = useIsOnline();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const visible = canAddLicenseToWallet(wallet, license);
  const offline = !isOnline || options.servedFromSnapshot;

  const addToWallet = useCallback(async () => {
    if (inFlight.current || offline) return;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    try {
      const url = await WALLETS[wallet].createUrl();
      await Linking.openURL(url);
      analytics.logEvent("license_wallet_add", {
        wallet,
        outcome: "opened",
      });
    } catch (err) {
      const status = err instanceof WalletLinkError ? err.status : undefined;
      logger.warn("Wallet pass link failed", undefined, { wallet, status });
      analytics.logEvent("license_wallet_add", {
        wallet,
        outcome: "error",
        status,
      });
      if (mounted.current) {
        setError(
          err instanceof WalletLinkError
            ? err.message
            : WALLETS[wallet].genericError,
        );
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setLoading(false);
    }
  }, [offline, wallet]);

  return { state: { visible, offline, loading, error }, addToWallet };
}
