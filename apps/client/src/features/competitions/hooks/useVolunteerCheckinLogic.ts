import axios from "axios";
import { useCallback, useEffect, useState } from "react";
import { Alert } from "react-native";
import { offlineCheckinVerdict } from "../../license/components/OfflineCheckinOverlay";
import {
  checkInOffline,
  purgeExpiredCheckins,
  refreshCheckinList,
  refreshCheckinPolicy,
  refreshEntryQrKeys,
  type OfflineCheckinResult,
} from "../../license/services/offlineCheckin";
import { createLogger } from "../../../utils/logger";
import { isSessionChanged } from "../../../api/tokenStoreErrors";
import {
  currentSessionGeneration,
  isSameSession,
} from "../../../utils/sessionGeneration";
import {
  CheckinResponse,
  CheckinService,
} from "../../license/services/CheckinService";
import { formatDiscipline } from "@ffd-connect/shared";

const logger = createLogger("useVolunteerCheckinLogic");

export const useVolunteerCheckinLogic = (
  competitionId: string,
  token: string,
) => {
  const [isScanning, setIsScanning] = useState(true);
  const [isValidating, setIsValidating] = useState(false);
  const [lastCheckin, setLastCheckin] = useState<CheckinResponse | null>(null);

  // Public keys for offline verification (#24), cached for the venue.
  useEffect(() => {
    refreshEntryQrKeys().catch(() => {});
    // Queued scans older than 12 h (and volunteer tokens) never linger.
    purgeExpiredCheckins().catch(() => {});
  }, []);

  // The competition's check-in policy (#668), cached for the venue: a static
  // QR is refused offline too when the rotating QR is mandatory; and its
  // entrance list (#1365).
  useEffect(() => {
    refreshCheckinPolicy(competitionId).catch(() => {});
    refreshCheckinList(competitionId, token).catch(() => {});
  }, [competitionId, token]);

  const handleBarCodeScanned = useCallback(
    async (qrData: string) => {
      if (isValidating) return;

      setIsValidating(true);
      setIsScanning(false);
      // Identity the scan belongs to (#902): never queued for the next one.
      const sessionGeneration = currentSessionGeneration();

      try {
        const response = await CheckinService.checkInAsVolunteer(
          competitionId,
          token,
          qrData,
        );
        setLastCheckin(response);
        Alert.alert(
          "Check-in réussi",
          `Participant: ${response.user.firstName} ${response.user.lastName}\n` +
            response.registrations
              .map((r) => `• ${formatDiscipline(r.event)}: ${r.status}`)
              .join("\n"),
        );
      } catch (error) {
        logger.error("Volunteer check-in error", error);
        // Identity changed since the scan (#902): the screen belongs to the
        // previous session — nothing to queue, nothing to show.
        if (!isSameSession(sessionGeneration)) return;
        // No answer at all (no network at the venue): verify the rotating QR
        // offline and queue the check-in for the next reconnect (#24). A
        // cancelled request is not a network failure.
        if (
          axios.isAxiosError(error) &&
          !error.response &&
          !axios.isCancel(error)
        ) {
          let offline: OfflineCheckinResult;
          try {
            offline = await checkInOffline({
              qrData,
              endpoint: "POST /competitions/checkin/volunteer",
              payload: { competitionId, token },
              competitionId,
              sessionGeneration,
            });
          } catch (offlineError) {
            if (isSessionChanged(offlineError)) return;
            throw offlineError;
          }
          const verdict = offlineCheckinVerdict(offline, "");
          Alert.alert(
            verdict.title,
            offline.holderName
              ? `${offline.holderName}\n\n${verdict.message}`
              : verdict.message,
          );
          return;
        }
        const errorWithResponse = error as {
          response?: { data?: { message?: string } };
        };
        const message =
          errorWithResponse.response?.data?.message ??
          "Une erreur est survenue lors du check-in";
        Alert.alert("Erreur", message);
      } finally {
        setIsValidating(false);
      }
    },
    [competitionId, token, isValidating],
  );

  return {
    state: {
      isScanning,
      isValidating,
      lastCheckin,
    },
    actions: {
      setIsScanning,
      handleBarCodeScanned,
      reset: () => {
        setLastCheckin(null);
        setIsScanning(true);
      },
    },
  };
};
