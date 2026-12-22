import React from "react";
import { Alert, StyleSheet, View } from "react-native";
import { AppButton } from "../../../../components/AppButton";
import { AppText } from "../../../../components/AppText";
import { ERROR_MESSAGES } from "../../../../constants/errorMessages";
import type { AppTheme } from "../../../../context/ThemeContext";
import type {
  ClubPartnerRequestDto,
  PartnerRequestValidatedDto,
} from "../../../../services/api/partner-request-api";
import { joinA11yLabel } from "../../../../utils/a11y";
import { announce } from "../../../../utils/announce";
import { formatSuggestedCoupleLevels } from "../../../../utils/competitionLevel";
import { formatDiscipline } from "../../../../utils/discipline";

const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`.trim();

const withClub = (p: {
  firstName: string;
  lastName: string;
  clubName: string | null;
}) => (p.clubName ? `${fullName(p)} (${p.clubName})` : fullName(p));

/** Same wording as the couple-creation summary (CreateCouple). */
export function partnerRequestSuggestion(r: ClubPartnerRequestDto) {
  return {
    age: r.coupleAgeGroup ?? "Non calculée (dates de naissance requises)",
    level: formatSuggestedCoupleLevels(r),
    categories: r.suggestedCategories.length
      ? r.suggestedCategories.map((c) => formatDiscipline(c)).join(", ")
      : "—",
  };
}

export const CLUB_PARTNER_REQUESTS_LOAD_ERROR =
  "Impossible de charger les demandes des danseurs.";

interface ClubPartnerRequestsSectionProps {
  theme: AppTheme;
  requests: ClubPartnerRequestDto[];
  busyId: string | null;
  /** Loading the requests failed: the list shown is not known. */
  loadError: boolean;
  onRetry: () => void;
  onValidate: (args: {
    id: string;
    accepted: boolean;
  }) => Promise<PartnerRequestValidatedDto>;
}

/**
 * « Demandes des danseurs » (#875): couple requests made by a licensee of the
 * club and already accepted by the partner. Validating creates the couple
 * (then waiting for the partner's club when it is another one).
 */
export function ClubPartnerRequestsSection({
  theme,
  requests,
  busyId,
  loadError,
  onRetry,
  onValidate,
}: ClubPartnerRequestsSectionProps) {
  if (requests.length === 0 && !loadError) return null;

  const decide = (r: ClubPartnerRequestDto, accepted: boolean) => {
    onValidate({ id: r.id, accepted })
      .then((res) => {
        if (!accepted) {
          announce("Demande refusée");
          return;
        }
        Alert.alert(
          "Couple créé",
          res.partnershipStatus === "PENDING_SECOND_CLUB"
            ? "En attente de validation par le club partenaire."
            : `${fullName(r.requester)} et ${fullName(r.partner)} forment désormais un couple.`,
        );
      })
      .catch((e: unknown) =>
        Alert.alert(
          "Erreur",
          e instanceof Error && e.message
            ? e.message
            : ERROR_MESSAGES.OPERATION_FAILED,
        ),
      );
  };

  const confirmRefuse = (r: ClubPartnerRequestDto) => {
    Alert.alert(
      "Refuser la demande ?",
      `${fullName(r.requester)} et ${fullName(r.partner)} seront prévenus du refus.`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Refuser",
          style: "destructive",
          onPress: () => decide(r, false),
        },
      ],
    );
  };

  return (
    <View testID="club-partner-requests" style={styles.section}>
      <AppText
        variant="h3"
        accessibilityRole="header"
        style={[styles.title, { color: theme.text }]}
      >
        Demandes des danseurs
      </AppText>
      {loadError && (
        <View style={styles.errorRow} testID="club-partner-requests-error">
          <AppText
            variant="body"
            accessibilityLiveRegion="polite"
            style={[styles.flex1, { color: theme.textSecondary }]}
          >
            {CLUB_PARTNER_REQUESTS_LOAD_ERROR}
          </AppText>
          <AppButton
            title="Réessayer"
            variant="outline"
            size="compact"
            onPress={onRetry}
            testID="club-partner-requests-retry"
            accessibilityLabel="Réessayer de charger les demandes des danseurs"
            accessibilityHint="Recharge la liste des demandes"
          />
        </View>
      )}
      {requests.map((r) => {
        const couple = `${fullName(r.requester)} et ${fullName(r.partner)}`;
        const suggestion = partnerRequestSuggestion(r);
        const busy = busyId === r.id;
        return (
          <View
            key={r.id}
            testID={`club-partner-request-${r.id}`}
            style={[
              styles.card,
              { backgroundColor: theme.surface, borderColor: theme.border },
            ]}
          >
            <View
              accessible
              accessibilityLabel={joinA11yLabel([
                `Demande de couple de ${withClub(r.requester)} avec ${withClub(r.partner)}`,
                r.interClub ? "inter-club" : null,
                `classe d'âge ${suggestion.age}`,
                `niveau conseillé ${suggestion.level}`,
                `types de danse ${suggestion.categories}`,
              ])}
              accessibilityHint="Valider ou refuser dans les boutons qui suivent"
            >
              <View style={styles.titleRow}>
                <AppText
                  variant="body"
                  style={[styles.flex1, styles.bold, { color: theme.text }]}
                >
                  {fullName(r.requester)} & {fullName(r.partner)}
                </AppText>
                {r.interClub && (
                  <View
                    style={[styles.badge, { backgroundColor: theme.mutedFill }]}
                  >
                    <AppText variant="caption" style={{ color: theme.onMuted }}>
                      Inter-club
                    </AppText>
                  </View>
                )}
              </View>
              {r.interClub && r.partner.clubName ? (
                <AppText
                  variant="caption"
                  style={{ color: theme.textSecondary }}
                >
                  {`Partenaire licencié à ${r.partner.clubName}`}
                </AppText>
              ) : null}
              <AppText
                variant="caption"
                style={[styles.mt4, { color: theme.textSecondary }]}
              >
                {`Classe d'âge : ${suggestion.age}\nNiveau conseillé : ${suggestion.level}\nTypes de danse : ${suggestion.categories}`}
              </AppText>
            </View>
            <View style={styles.actions}>
              <AppButton
                title="Refuser"
                variant="outline"
                size="compact"
                disabled={busy}
                onPress={() => confirmRefuse(r)}
                accessibilityLabel={`Refuser la demande de ${couple}`}
                accessibilityHint="Demande une confirmation"
              />
              <AppButton
                title="Valider"
                size="compact"
                disabled={busy}
                loading={busy}
                onPress={() => decide(r, true)}
                accessibilityLabel={`Valider la demande de ${couple}`}
                accessibilityHint={
                  r.interClub
                    ? "Crée le couple, à confirmer ensuite par le club du partenaire"
                    : "Crée le couple"
                }
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 16 },
  title: { marginBottom: 8 },
  card: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  flex1: { flex: 1 },
  bold: { fontWeight: "600" },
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
});
