import React, { useEffect } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../components/AppText";
import type { ThemeContextType } from "../../../context/ThemeContext";
import { theme } from "../../../theme";
import { announce } from "../../../utils/announce";
import { offlineCheckinAnnouncement } from "../utils/scanAnnouncement";
import {
  OFFLINE_CHECKIN_MESSAGES,
  type OfflineCheckinResult,
} from "../services/offlineCheckin";

// The verdict header carries white text: deep tones keep it AA (#4CAF50 was
// 2.8:1, #FF9800 2.2:1).
const GREEN = theme.colors.successDeep;
const ORANGE = theme.colors.warningDeep;
// Same reason for the red: the dark theme's bright danger is 3.76:1 under
// white, the deep red 4.83:1 in both themes.
const RED = theme.colors.error;

interface Verdict {
  title: string;
  color: string;
  message: string;
}

/** « Liste du 26/12 à 08:15 » : the staff judges how old the answer is. */
function listAge(generatedAt?: string): string {
  if (!generatedAt) return "";
  const date = new Date(generatedAt);
  const day = date.toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "2-digit",
  });
  const time = date.toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return ` (Liste du ${day} à ${time}.)`;
}

/** Genuine, fresh QR: the entrance list, when there is one, has the last word. */
function validVerdict(result: OfflineCheckinResult, danger: string): Verdict {
  const age = listAge(result.listGeneratedAt);
  switch (result.registration) {
    case "UNPAID":
      return {
        title: "DROITS NON PAYÉS (HORS LIGNE)",
        color: danger,
        message: OFFLINE_CHECKIN_MESSAGES.UNPAID + age,
      };
    case "NOT_LISTED":
      return {
        title: "INSCRIPTION NON TROUVÉE (HORS LIGNE)",
        color: ORANGE,
        message: OFFLINE_CHECKIN_MESSAGES.NOT_LISTED + age,
      };
    case "PAID":
      return {
        title: "INSCRIPTION VÉRIFIÉE (HORS LIGNE)",
        color: GREEN,
        message: OFFLINE_CHECKIN_MESSAGES.PAID_QUEUED + age,
      };
    case undefined:
      return {
        title: "LICENCE VÉRIFIÉE (HORS LIGNE)",
        color: GREEN,
        message: result.queued
          ? OFFLINE_CHECKIN_MESSAGES.VALID_QUEUED
          : OFFLINE_CHECKIN_MESSAGES.VALID_NOT_QUEUED,
      };
  }
}

export function offlineCheckinVerdict(
  result: OfflineCheckinResult,
  danger: string,
): Verdict {
  switch (result.status) {
    case "VALID":
      return validVerdict(result, danger);
    case "STALE":
      return {
        title: "QR PÉRIMÉ",
        color: danger,
        message: OFFLINE_CHECKIN_MESSAGES.STALE,
      };
    case "INVALID_SIGNATURE":
      return {
        title: "QR INVALIDE",
        color: danger,
        message: OFFLINE_CHECKIN_MESSAGES.INVALID_SIGNATURE,
      };
    case "NOT_ENTRY_QR":
      return {
        title: "VÉRIFICATION EN LIGNE REQUISE",
        color: ORANGE,
        message: OFFLINE_CHECKIN_MESSAGES.NOT_ENTRY_QR,
      };
    case "STATIC_QR_REFUSED":
      return {
        title: "QR STATIQUE REFUSÉ",
        color: danger,
        message: OFFLINE_CHECKIN_MESSAGES.STATIC_QR_REFUSED,
      };
    case "NO_KEYS":
      return {
        title: "VÉRIFICATION IMPOSSIBLE",
        color: ORANGE,
        message: OFFLINE_CHECKIN_MESSAGES.NO_KEYS,
      };
  }
}

/**
 * Result of a scan verified without network (#24): green only for a genuine,
 * fresh rotating QR not contradicted by the entrance list (#1365). The holder
 * name comes from the signed QR, for the staff to compare with the person in
 * front of them.
 */
export function OfflineCheckinOverlay({
  result,
  onClose,
  currentTheme,
}: {
  result: OfflineCheckinResult | null;
  onClose: () => void;
  currentTheme: ThemeContextType["theme"];
}) {
  const danger = RED;
  // The verdict is only shown over the camera: speak it once per scan (#22).
  useEffect(() => {
    if (!result) return;
    const { title, message } = offlineCheckinVerdict(result, danger);
    announce(offlineCheckinAnnouncement(title, message, result.holderName));
  }, [result, danger]);

  if (!result) return null;
  const verdict = offlineCheckinVerdict(result, danger);

  return (
    <View
      style={styles.overlay}
      testID="scanner-offline-overlay"
      accessibilityViewIsModal
    >
      <View style={[styles.card, { backgroundColor: currentTheme.surface }]}>
        <View style={[styles.header, { backgroundColor: verdict.color }]}>
          <AppText
            variant="h3"
            style={styles.whiteText}
            accessibilityRole="header"
          >
            {verdict.title}
          </AppText>
        </View>
        <View style={styles.content}>
          {result.holderName ? (
            <AppText
              variant="h3"
              style={[styles.centered, { color: currentTheme.text }]}
              testID="scanner-offline-holder"
            >
              {result.holderName}
            </AppText>
          ) : null}
          {result.licenseNumber ? (
            <AppText
              variant="caption"
              style={[styles.centered, { color: currentTheme.textSecondary }]}
              accessibilityLabel={`Licence ${result.licenseNumber}`}
              accessibilityHint="À comparer avec la licence présentée"
            >
              {result.licenseNumber}
            </AppText>
          ) : null}
          <AppText
            variant="body"
            style={[styles.message, { color: currentTheme.text }]}
            testID="scanner-offline-message"
          >
            {verdict.message}
          </AppText>
          <TouchableOpacity
            testID="scanner-offline-close-button"
            accessibilityRole="button"
            accessibilityLabel="Fermer le résultat et scanner un autre code"
            accessibilityHint="Fermer et retourner au scanner"
            style={[styles.closeButton, { borderColor: currentTheme.border }]}
            onPress={onClose}
          >
            <AppText variant="button" style={{ color: currentTheme.text }}>
              Scanner un autre code
            </AppText>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFill,
    zIndex: 20,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    backgroundColor: "rgba(0,0,0,0.8)",
  },
  card: {
    width: "100%",
    borderRadius: 16,
    overflow: "hidden",
  },
  header: {
    width: "100%",
    paddingVertical: 16,
    alignItems: "center",
  },
  content: {
    padding: 20,
    alignItems: "center",
  },
  centered: {
    textAlign: "center",
  },
  message: {
    textAlign: "center",
    marginTop: 12,
  },
  closeButton: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 8,
    borderWidth: 1,
    width: "100%",
    alignItems: "center",
    marginTop: 20,
  },
  whiteText: {
    color: "#fff",
    textAlign: "center",
  },
});
