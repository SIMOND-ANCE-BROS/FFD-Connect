import React from "react";
import { Alert, useWindowDimensions, View } from "react-native";
import { AppButton } from "../../../../components/AppButton";
import { AppText } from "../../../../components/AppText";
import { WRAP_FROM_SCALE } from "../../../../components/WrappingText";
import type { AppTheme } from "../../../../context/ThemeContext";
import type { Event } from "../../context/CompetitionContext";
import { getEligibilityReasonLabel, styles } from "./competition-detail.styles";
import { formatDiscipline } from "@ffd-connect/shared";
import { joinA11yLabel } from "../../../../utils/a11y";
import { eventAgeLabel } from "../../../../utils/ageGroup";

interface CompetitionEventCardProps {
  currentTheme: AppTheme;
  event: Event;
  isRegistered: boolean;
  eligibility: { eligible: boolean; reason?: string };
  isOrganizer: boolean;
  /** Dancer or guest: eligibility and own registration are shown. */
  canEnter?: boolean;
  canSelfRegister: boolean | undefined;
  /** Shows the « Résultats » button (PAST + LIVE). */
  showResults: boolean;
  /** Registration buttons; they stay beside the results on the first day. */
  showRegistration?: boolean;
  /** Past event known to have no published result: said, not a dead end. */
  noResults?: boolean;
  onNavigateResults: () => void;
  onRegister: (event: Event) => void;
  onUnregister: (event: Event) => void;
  /**
   * Guest (eligibility reason `GUEST`): « S'inscrire » sends them to sign in,
   * then back to this competition (#20). Without it the guest only sees
   * « Connexion requise ».
   */
  onSignInToRegister?: () => void;
  /** Action queued offline for this event, waiting for the network (#416). */
  pendingAction?: "register" | "unregister";
  /**
   * Row of a grouped card: the discipline / age class / type are in the
   * group header, the row only names what sets this event apart (level…).
   */
  variantLabel?: string;
}

export function CompetitionEventCard({
  currentTheme,
  event,
  isRegistered,
  eligibility,
  isOrganizer,
  canEnter = !isOrganizer,
  canSelfRegister,
  showResults,
  showRegistration = !showResults,
  noResults = false,
  onNavigateResults,
  onRegister,
  onUnregister,
  onSignInToRegister,
  pendingAction,
  variantLabel,
}: CompetitionEventCardProps) {
  // Buttons below the description: beside it, the event name was broken in the
  // middle of a word (#22).
  const largeText = useWindowDimensions().fontScale >= WRAP_FROM_SCALE;
  const showLicenceActions = canEnter;
  // A guest is not "not eligible": they just need an account first.
  const guestSignIn =
    showLicenceActions &&
    eligibility.reason === "GUEST" &&
    onSignInToRegister !== undefined;
  const embedded = variantLabel !== undefined;
  // Every row repeats the same buttons ("S'inscrire", "Inscrits"…): the
  // screen reader must say WHICH event each one acts on (RGAA 6.1).
  const eventName = joinA11yLabel([
    formatDiscipline(event.category),
    event.dance,
    eventAgeLabel(event),
    variantLabel,
    event.eventType === "SOLO" ? "solo" : "couple",
  ]);
  const showNotEligible =
    !eligibility.eligible &&
    !isRegistered &&
    showLicenceActions &&
    !guestSignIn &&
    // Nothing left to enter once registrations are over.
    showRegistration;
  // Greyed by its colour: fading the row took its text below 4.5:1.
  const nameColor = showNotEligible
    ? currentTheme.textSecondary
    : currentTheme.text;

  return (
    <View
      testID={embedded ? `event-row-${event.id}` : undefined}
      style={[
        embedded
          ? styles.eventRow
          : [styles.eventCard, { backgroundColor: currentTheme.surface }],
      ]}
    >
      <View
        testID={`event-body-${event.id}`}
        style={[styles.eventCardBody, largeText && styles.eventCardBodyStacked]}
      >
        {/* Event description = one screen-reader stop (name, pending state,
            eligibility). Only Text inside, so grouping hides no control. */}
        <View
          style={[styles.eventInfo, largeText && styles.eventInfoStacked]}
          accessible
          accessibilityHint="Description de l'épreuve ; les boutons suivent"
          accessibilityLabel={joinA11yLabel([
            eventName,
            pendingAction && showLicenceActions
              ? pendingAction === "register"
                ? "inscription en attente de réseau"
                : "désinscription en attente de réseau"
              : null,
            isRegistered && showLicenceActions ? "inscrit" : null,
            showNotEligible ? "non éligible" : null,
            showNotEligible && eligibility.reason
              ? getEligibilityReasonLabel(eligibility.reason)
              : null,
          ])}
        >
          {embedded ? (
            <AppText variant="body" weight="600" color={nameColor}>
              {variantLabel}
            </AppText>
          ) : (
            <>
              <AppText variant="h3" color={nameColor}>
                {formatDiscipline(event.category)}
              </AppText>
              <AppText
                variant="caption"
                color={currentTheme.textSecondary}
                style={styles.eventDetails}
              >
                {event.dance && `${event.dance} • `}
                {eventAgeLabel(event)}
                {event.eventType === "SOLO" ? " • Solo" : " • Couple"}
              </AppText>
            </>
          )}
          {pendingAction && showLicenceActions && (
            <AppText
              testID={`pending-event-${event.id}`}
              variant="caption"
              color={currentTheme.warningText}
              weight="600"
            >
              {pendingAction === "register"
                ? "Inscription en attente de réseau"
                : "Désinscription en attente de réseau"}
            </AppText>
          )}
          {showNotEligible && (
            <View style={styles.notEligibleBadge}>
              <AppText
                variant="caption"
                color={currentTheme.dangerText}
                weight="600"
              >
                Non éligible
              </AppText>
              {eligibility.reason && (
                <AppText
                  variant="caption"
                  color={currentTheme.textSecondary}
                  style={styles.notEligibleReason}
                >
                  {getEligibilityReasonLabel(eligibility.reason)}
                </AppText>
              )}
            </View>
          )}
        </View>

        <View style={styles.eventActionsColumn}>
          {showResults && noResults ? (
            <AppText variant="caption" color={currentTheme.textSecondary}>
              Aucun résultat
            </AppText>
          ) : showResults ? (
            <AppButton
              title="Résultats"
              onPress={onNavigateResults}
              variant="primary"
              size="compact"
              accessibilityLabel={`Résultats : ${eventName}`}
              accessibilityHint="Ouvre les résultats de cette épreuve"
            />
          ) : null}
          {showRegistration && (
            <>
              <AppButton
                title="Inscrits"
                variant="outline"
                size="compact"
                onPress={() =>
                  Alert.alert(
                    "Inscrits",
                    "La liste des inscrits sera bientôt disponible.",
                  )
                }
                accessibilityLabel={`Inscrits : ${eventName}`}
                accessibilityHint="Affiche les participants inscrits à cette épreuve"
              />

              {isOrganizer && (
                <AppButton
                  title="Inscrire"
                  onPress={() => {
                    onRegister(event);
                  }}
                  variant="outline"
                  size="compact"
                  accessibilityLabel={`Inscrire des membres : ${eventName}`}
                  accessibilityHint="Choisir les membres du club à inscrire"
                />
              )}

              {showLicenceActions && isRegistered && (
                <AppButton
                  testID={`unregister-event-${event.id}`}
                  title="Désinscrire"
                  onPress={() => {
                    onUnregister(event);
                  }}
                  variant="outline"
                  size="compact"
                  accessibilityLabel={`Se désinscrire : ${eventName}`}
                  accessibilityHint="Annule votre inscription à cette épreuve"
                />
              )}
              {showLicenceActions &&
                !isRegistered &&
                eligibility.eligible &&
                canSelfRegister !== false && (
                  <AppButton
                    testID={`register-event-${event.id}`}
                    title="S'inscrire"
                    onPress={() => {
                      onRegister(event);
                    }}
                    variant="primary"
                    size="compact"
                    accessibilityLabel={`S'inscrire : ${eventName}`}
                    accessibilityHint="Vous inscrit à cette épreuve"
                  />
                )}
              {guestSignIn && (
                <AppButton
                  testID={`guest-register-event-${event.id}`}
                  title="S'inscrire"
                  onPress={onSignInToRegister}
                  variant="primary"
                  size="compact"
                  accessibilityLabel={`S'inscrire : ${eventName}`}
                  accessibilityHint="Connectez-vous ou créez un compte pour vous inscrire, puis revenez sur cette compétition"
                />
              )}
              {showLicenceActions &&
                !isRegistered &&
                eligibility.eligible &&
                canSelfRegister === false && (
                  <AppText
                    variant="caption"
                    style={[
                      styles.italicCenter,
                      { color: currentTheme.textSecondary },
                    ]}
                  >
                    Inscription par le club
                  </AppText>
                )}
            </>
          )}
        </View>
      </View>
    </View>
  );
}
