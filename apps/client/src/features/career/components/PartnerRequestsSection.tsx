import { UserPlus } from "lucide-react-native";
import React, { useRef, useState } from "react";
import {
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import type { AppTheme } from "../../../context/ThemeContext";
import type {
  MyPartnerRequestsDto,
  PartnerRequestCreatedDto,
  PartnerRequestReceivedDto,
  PartnerRequestSentDto,
  PartnerRequestStatus,
  PartnerRequestStatusDto,
} from "../../../services/api/partner-request-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { announce } from "../../../utils/announce";
import { PartnerRequestModal } from "./PartnerRequestModal";

/** Status of a request I sent, as the dancer reads it. */
export const SENT_STATUS_LABELS: Record<PartnerRequestStatus, string> = {
  // Neutral on purpose: the number may designate no one (#875).
  PENDING_PARTNER: "Demande envoyée",
  PENDING_CLUB: "En attente du club",
  ACCEPTED: "Couple validé",
  DECLINED_BY_PARTNER: "Refusée par le partenaire",
  REJECTED_BY_CLUB: "Refusée par le club",
  CANCELLED: "Annulée",
};

/**
 * Hidden from the list: a cancelled request is gone for the dancer, an
 * accepted one shows as a partnership above.
 */
const HIDDEN_SENT_STATUSES: ReadonlySet<PartnerRequestStatus> = new Set([
  "CANCELLED",
  "ACCEPTED",
]);

const OPEN_STATUSES: ReadonlySet<PartnerRequestStatus> = new Set([
  "PENDING_PARTNER",
  "PENDING_CLUB",
]);

const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`.trim();

const errorMessage = (e: unknown) =>
  e instanceof Error && e.message ? e.message : ERROR_MESSAGES.OPERATION_FAILED;

export const PARTNER_REQUESTS_COPY = {
  LOAD_ERROR: "Impossible de charger vos demandes de couple.",
  /** Accepted too late: the requester left their club meanwhile. */
  NO_LONGER_CURRENT_TITLE: "Demande close",
  NO_LONGER_CURRENT: "Cette demande n'est plus d'actualité.",
} as const;

interface PartnerRequestsSectionProps {
  theme: AppTheme;
  requests: MyPartnerRequestsDto;
  busyId: string | null;
  /** Loading the requests failed: the lists shown are not known. */
  loadError: boolean;
  onRetry: () => void;
  onCreate: (licenseNumber: string) => Promise<PartnerRequestCreatedDto>;
  onRespond: (args: {
    id: string;
    accepted: boolean;
  }) => Promise<PartnerRequestStatusDto>;
  onCancel: (id: string) => Promise<unknown>;
}

/**
 * Couple requests in the Career tab (#875): requests received (to accept or
 * decline), requests sent (with their status), and the entry to ask the club
 * to register a couple with a partner designated by licence number.
 */
export function PartnerRequestsSection({
  theme,
  requests,
  busyId,
  loadError,
  onRetry,
  onCreate,
  onRespond,
  onCancel,
}: PartnerRequestsSectionProps) {
  const [formVisible, setFormVisible] = useState(false);
  // Focus back on the entry button when the form closes.
  const entryRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(formVisible, entryRef);

  const sent = requests.sent.filter((r) => !HIDDEN_SENT_STATUSES.has(r.status));

  const respond = (request: PartnerRequestReceivedDto, accepted: boolean) => {
    onRespond({ id: request.id, accepted })
      .then((res) => {
        if (res.status === "DECLINED_BY_PARTNER") {
          announce("Demande refusée");
          return;
        }
        // An acceptance waits for the club; any other status (CANCELLED: the
        // requester left their club, or came of age while the partner is a
        // minor) means the request was already over. Shown, not only
        // announced, since the request disappears from the list.
        if (res.status === "PENDING_CLUB") {
          announce("Demande acceptée");
          return;
        }
        Alert.alert(
          PARTNER_REQUESTS_COPY.NO_LONGER_CURRENT_TITLE,
          PARTNER_REQUESTS_COPY.NO_LONGER_CURRENT,
        );
      })
      .catch((e: unknown) => Alert.alert("Erreur", errorMessage(e)));
  };

  const confirmDecline = (request: PartnerRequestReceivedDto) => {
    Alert.alert(
      "Refuser la demande ?",
      `${fullName(request.requester)} sera prévenu que sa demande n'a pas été acceptée.`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Refuser",
          style: "destructive",
          onPress: () => respond(request, false),
        },
      ],
    );
  };

  const confirmCancel = (request: PartnerRequestSentDto) => {
    Alert.alert(
      "Annuler la demande ?",
      `La demande pour la licence ${request.partnerLicenseNumber} sera retirée.`,
      [
        { text: "Garder", style: "cancel" },
        {
          text: "Annuler la demande",
          style: "destructive",
          onPress: () => {
            onCancel(request.id)
              .then(() => announce("Demande annulée"))
              .catch((e: unknown) => Alert.alert("Erreur", errorMessage(e)));
          },
        },
      ],
    );
  };

  const cardStyle = [
    styles.card,
    { backgroundColor: theme.surface, borderColor: theme.border },
  ];

  return (
    <View testID="partner-requests-section">
      {loadError && (
        <View style={styles.errorRow} testID="partner-requests-error">
          <AppText
            variant="body"
            accessibilityLiveRegion="polite"
            style={[styles.flex1, { color: theme.textSecondary }]}
          >
            {PARTNER_REQUESTS_COPY.LOAD_ERROR}
          </AppText>
          <AppButton
            title="Réessayer"
            variant="outline"
            size="compact"
            onPress={onRetry}
            testID="partner-requests-retry"
            accessibilityLabel="Réessayer de charger les demandes de couple"
            accessibilityHint="Recharge la liste des demandes"
          />
        </View>
      )}
      {requests.received.map((r) => {
        const sentence = `${fullName(r.requester)} (${r.requesterClubName}) souhaite former un couple avec vous`;
        const busy = busyId === r.id;
        return (
          <View key={r.id} style={cardStyle} testID={`received-${r.id}`}>
            <AppText variant="body" style={{ color: theme.text }}>
              {sentence}
            </AppText>
            <AppText
              variant="caption"
              style={[styles.mt4, { color: theme.textSecondary }]}
            >
              Si vous acceptez, votre nom lui sera communiqué et votre club
              validera le couple.
            </AppText>
            <View style={styles.actions}>
              <AppButton
                title="Refuser"
                variant="outline"
                size="compact"
                disabled={busy}
                onPress={() => confirmDecline(r)}
                accessibilityLabel={`Refuser la demande de ${fullName(r.requester)}`}
                accessibilityHint="Demande une confirmation"
              />
              <AppButton
                title="Accepter"
                size="compact"
                disabled={busy}
                loading={busy}
                onPress={() => respond(r, true)}
                accessibilityLabel={`Accepter la demande de ${fullName(r.requester)}`}
                accessibilityHint="Votre club devra ensuite valider le couple"
              />
            </View>
          </View>
        );
      })}

      {sent.map((r) => {
        const partnerName = r.partner ? fullName(r.partner) : null;
        const title = partnerName ?? `Licence ${r.partnerLicenseNumber}`;
        // A status this build does not know (newer backend) shows as is.
        const labels: Partial<Record<string, string>> = SENT_STATUS_LABELS;
        const status = labels[r.status] ?? r.status;
        const open = OPEN_STATUSES.has(r.status);
        return (
          <View key={r.id} style={cardStyle} testID={`sent-${r.id}`}>
            <View
              accessible
              accessibilityLabel={joinA11yLabel([
                "Demande de couple",
                title,
                partnerName ? `licence ${r.partnerLicenseNumber}` : null,
                status,
              ])}
              accessibilityHint={
                open
                  ? "Le bouton qui suit annule la demande"
                  : "Demande terminée"
              }
            >
              <View style={styles.titleRow}>
                <AppText
                  variant="h3"
                  style={[styles.flex1, { color: theme.text }]}
                  numberOfLines={1}
                >
                  {title}
                </AppText>
                <View
                  style={[styles.badge, { backgroundColor: theme.mutedFill }]}
                >
                  <AppText variant="caption" style={{ color: theme.onMuted }}>
                    {status}
                  </AppText>
                </View>
              </View>
              {partnerName ? (
                <AppText
                  variant="caption"
                  style={{ color: theme.textSecondary }}
                >
                  {`Licence ${r.partnerLicenseNumber}`}
                </AppText>
              ) : null}
            </View>
            {open && (
              <View style={styles.actions}>
                <AppButton
                  title="Annuler la demande"
                  variant="outline"
                  size="compact"
                  disabled={busyId === r.id}
                  onPress={() => confirmCancel(r)}
                  accessibilityLabel={`Annuler la demande pour la licence ${r.partnerLicenseNumber}`}
                  accessibilityHint="Demande une confirmation"
                />
              </View>
            )}
          </View>
        );
      })}

      <TouchableOpacity
        ref={entryRef}
        testID="partner-request-open"
        style={[styles.entry, { borderColor: theme.primary }]}
        onPress={() => setFormVisible(true)}
        accessibilityRole="button"
        accessibilityLabel="Demander l'ajout de mon partenaire"
        accessibilityHint={
          "Saisissez son numéro de licence ; il confirme, puis votre club valide"
        }
        activeOpacity={0.7}
      >
        <UserPlus size={18} color={theme.primary} />
        <AppText
          variant="button"
          style={[styles.entryText, { color: theme.primary }]}
        >
          Demander l'ajout de mon partenaire
        </AppText>
      </TouchableOpacity>

      <PartnerRequestModal
        theme={theme}
        visible={formVisible}
        onClose={() => setFormVisible(false)}
        onSubmit={onCreate}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  flex1: { flex: 1 },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  mt4: { marginTop: 4 },
  errorRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  entry: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
  },
  entryText: { marginLeft: 8 },
});
