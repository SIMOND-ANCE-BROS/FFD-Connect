import axios from "axios";
import type { BarcodeScanningResult } from "expo-camera";
import { useCallback, useEffect, useRef, useState } from "react";
import { useCameraAccess } from "../../../hooks/useCameraAccess";
import { analytics } from "../../../services/analytics";
import { createLogger } from "../../../utils/logger";
import { isSessionChanged } from "../../../api/tokenStoreErrors";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";
import { CheckinResponse, CheckinService } from "../services/CheckinService";
import {
  checkInOffline,
  purgeExpiredCheckins,
  refreshCheckinList,
  refreshCheckinPolicy,
  refreshEntryQrKeys,
  type OfflineCheckinResult,
} from "../services/offlineCheckin";
import {
  loadActiveCompetitionId,
  saveActiveCompetitionId,
} from "../utils/activeCompetitionStorage";

const logger = createLogger("useScannerLogic");

const NO_ACTIVE_COMPETITION = "Aucune compétition active aujourd'hui.";
const ACTIVE_COMPETITION_UNREACHABLE =
  "Impossible de retrouver la compétition du jour sans réseau. Ouvrez le scanner une première fois avec du réseau le jour de la compétition.";

export const useScannerLogic = (initialCompetitionId?: string) => {
  const {
    isKnown: isPermissionKnown,
    hasPermission,
    canAskAgain,
    requestPermission,
    allowCamera,
  } = useCameraAccess();

  // Local State
  const [competitionId, setCompetitionId] = useState<string | null>(
    initialCompetitionId ?? null,
  );
  const [isFetchingCompetition, setIsFetchingCompetition] =
    useState(!initialCompetitionId);
  /** Bumped by « scan again » to look for today's competition once more. */
  const [identifyAttempt, setIdentifyAttempt] = useState(0);

  const [torch, setTorch] = useState<"off" | "on">("off");
  const [isActive, setIsActive] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [result, setResult] = useState<CheckinResponse | null>(null);
  const [offlineResult, setOfflineResult] =
    useState<OfflineCheckinResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Public keys for offline verification (#24): refreshed while online,
  // cached for the gym without network.
  useEffect(() => {
    refreshEntryQrKeys().catch(() => {});
    // Queued scans older than 12 h (and volunteer tokens) never linger.
    purgeExpiredCheckins().catch(() => {});
  }, []);

  // The competition's check-in policy (#668), cached so a static QR is
  // refused offline too when the rotating QR is mandatory; and its entrance
  // list (#1365).
  useEffect(() => {
    if (!competitionId) return;
    refreshCheckinPolicy(competitionId).catch(() => {});
    refreshCheckinList(competitionId).catch(() => {});
  }, [competitionId]);

  // Initial Permission Request — une seule fois, et seulement si iOS accepte
  // encore d'afficher le prompt (sinon requestPermission() se résout en silence
  // et l'utilisateur croit que le bouton ne fait rien).
  // Android still allows asking after a first refusal, and the answer is a new
  // `permission` object: without this guard the prompt came back in a loop.
  // Decided on the first known permission only: a refusal given later through
  // the button turns `canAskAgain` back to true and must not prompt again.
  const openingHandled = useRef(false);
  useEffect(() => {
    if (openingHandled.current || !isPermissionKnown) return;
    openingHandled.current = true;
    if (!hasPermission && canAskAgain) requestPermission().catch(() => {});
  }, [isPermissionKnown, hasPermission, canAskAgain, requestPermission]);

  // Today's competition, when the scanner was not opened from one. Without an
  // answer from the server, the one fetched earlier today applies (#668).
  useEffect(() => {
    if (competitionId) return;
    let cancelled = false;
    const identify = async () => {
      setIsFetchingCompetition(true);
      let id: string | null;
      let missing = NO_ACTIVE_COMPETITION;
      try {
        id = (await CheckinService.getActiveCompetition())?.id ?? null;
        await saveActiveCompetitionId(id);
      } catch (err) {
        logger.warn(
          "Active competition not fetched, using the cached one",
          err,
        );
        id = await loadActiveCompetitionId();
        missing = ACTIVE_COMPETITION_UNREACHABLE;
      }
      if (cancelled) return;
      if (id) setCompetitionId(id);
      else setError(missing);
      setIsFetchingCompetition(false);
    };
    void identify();
    return () => {
      cancelled = true;
    };
  }, [competitionId, identifyAttempt]);

  const handleBarcodeScanned = useCallback(
    async ({ data }: BarcodeScanningResult) => {
      if (!isActive || isLoading) return;
      if (!competitionId) {
        // If validation logic requires competition ID, we can't proceed.
        // But if we are still fetching, we wait. If failed, we show error.
        if (!isFetchingCompetition && !error)
          setError("Aucune compétition identifiée.");
        return;
      }

      if (!data) return;

      setIsActive(false);
      setIsLoading(true);
      setError(null);
      // Identity the scan belongs to (#902): never queued for the next one.
      const sessionGeneration = currentSessionGeneration();

      try {
        // Not the payload: it identifies the licensee (#990).
        logger.debug("Processing code");
        const response = await CheckinService.checkIn(competitionId, data);
        setResult(response);
        const hasSuccess = response.registrations.some(
          (r) => r.status === "SUCCESS" || r.status === "ALREADY_CHECKED_IN",
        );
        if (hasSuccess) {
          analytics.logEvent("license_scan", { competition_id: competitionId });
        }
      } catch (err) {
        logger.error("Checkin Error:", err);
        // Surface le message MÉTIER du backend (« Utilisateur introuvable… »,
        // « Aucune inscription confirmée… ») plutôt que « Request failed with
        // status code 404 » d'axios.
        // No answer at all (gym without network): verify the rotating QR
        // offline and queue the check-in for the next reconnect (#24).
        // Identity changed since the scan (#902): the screen belongs to the
        // previous session — nothing to queue, nothing to show. A cancelled
        // request is not a network failure.
        if (!isSameSession(sessionGeneration)) return;
        if (axios.isAxiosError(err) && !err.response && !axios.isCancel(err)) {
          try {
            setOfflineResult(
              await checkInOffline({
                qrData: data,
                endpoint: `POST /competitions/${competitionId}/checkin`,
                competitionId,
                sessionGeneration,
              }),
            );
          } catch (offlineError) {
            if (!isSessionChanged(offlineError)) throw offlineError;
          }
          return;
        }
        let message = "Une erreur est survenue lors du scan.";
        if (axios.isAxiosError(err)) {
          const data = err.response?.data as { message?: string } | undefined;
          message = data?.message ?? message;
        } else if (err instanceof Error) {
          message = err.message;
        }
        setError(message);
      } finally {
        setIsLoading(false);
      }
    },
    [isActive, isLoading, competitionId, isFetchingCompetition, error],
  );

  const resetScan = useCallback(() => {
    setResult(null);
    setOfflineResult(null);
    setError(null);
    setIsActive(true);
    setIsLoading(false);
    // No effect once the competition is known.
    setIdentifyAttempt((attempt) => attempt + 1);
  }, []);

  const toggleTorch = useCallback(() => {
    setTorch((prev) => (prev === "on" ? "off" : "on"));
  }, []);

  const simulateScan = useCallback((success: boolean) => {
    setIsActive(false);
    setIsLoading(true);
    setError(null);

    // Fake network delay
    const timer = setTimeout(() => {
      if (success) {
        setResult({
          user: { firstName: "Jean", lastName: "DUPONT" },
          registrations: [
            {
              event: "Latin Serie A",
              status: "SUCCESS",
              bibNumber: 42,
              partner: "Marie DUPONT",
            },
          ],
        });
      } else {
        setError("Utilisateur non inscrit ou droits non payés");
      }
      setIsLoading(false);
    }, 1000);

    return () => clearTimeout(timer);
  }, []);

  return {
    state: {
      hasPermission,
      canAskAgain,
      torch,
      isActive,
      isLoading,
      result,
      offlineResult,
      error,
    },
    actions: {
      allowCamera,
      toggleTorch,
      resetScan,
      simulateScan,
      handleBarcodeScanned,
    },
  };
};
