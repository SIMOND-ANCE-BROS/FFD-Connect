import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AppModal } from "../../components/AppModal";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppButton } from "../../components/AppButton";
import { AppText } from "../../components/AppText";
import { getSessionGeneration } from "../../api/tokenStore";
import { useTheme } from "../../context/ThemeContext";
import { useCguStore } from "../../stores/cgu.store";
import { acceptCgu, CguSubject, needsCguAcceptance } from "./cguConsent";
import { currentCguSubject } from "./cguSubject";
import { LEGAL_DOCUMENTS } from "./legalContent";

interface CguAcceptanceModalProps {
  /**
   * A session that may be asked: signed in (account or guest) and not a
   * support session. Its changes (sign-in, sign-out, guest, impersonation)
   * re-run the check for the new identity.
   */
  active: boolean;
  /** Guest session: the acceptance belongs to the device, not an account. */
  isGuest: boolean;
  /** The user refuses: ends the session, back to the login screen. */
  onDecline: () => void;
}

/**
 * Acceptation des CGU (#424), par compte (#894).
 *
 * Montée une fois à la racine (AppNavigator) ; elle vérifie elle-même si la
 * session en cours a accepté la version courante (le compte côté serveur, un
 * invité sur l'appareil) et ne rend rien sinon. Le texte intégral est
 * scrollable dans la modale — pas de dépendance à la navigation.
 */
export const CguAcceptanceModal = ({
  active,
  isGuest,
  onDecline,
}: CguAcceptanceModalProps) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // Who is asked; null = nobody (state unknown, accepted, or not eligible).
  const [pending, setPending] = useState<CguSubject | null>(null);
  const setSettled = useCguStore((s) => s.setSettled);

  useEffect(() => {
    setPending(null);
    setSettled(false);
    if (!active) return;
    // The identity may change while the check is in flight: a stale answer
    // must never ask the next session.
    const run = { current: true };
    void (async () => {
      try {
        // Before reading the identity: a switch landing during the check
        // must not let a resend go out with the next account's token.
        const generation = getSessionGeneration();
        const subject = await currentCguSubject();
        if (!subject || !(await needsCguAcceptance(subject, generation))) {
          if (run.current) setSettled(true);
          return;
        }
        if (run.current) setPending(subject);
      } catch {
        // Unreadable state: never block the app, asked again next launch.
        if (run.current) setSettled(true);
      }
    })();
    return () => {
      run.current = false;
    };
  }, [active, isGuest, setSettled]);

  if (!active || pending === null) return null;

  const cgu = LEGAL_DOCUMENTS.cgu;

  const handleAccept = () => {
    setPending(null);
    setSettled(true);
    void acceptCgu(pending);
  };

  const handleDecline = () => {
    setPending(null);
    onDecline();
  };

  return (
    <AppModal
      visible
      transparent
      animationType="slide"
      // Android back button: a guest just leaves. An account is not signed
      // out by a stray press, it has the button below.
      onRequestClose={isGuest ? handleDecline : undefined}
    >
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {
              backgroundColor: theme.surface,
              // The accept button stays above the home indicator.
              paddingBottom: Math.max(32, insets.bottom + 20),
            },
          ]}
          accessibilityViewIsModal
        >
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            testID="cgu-modal-scroll"
          >
            {/* Scrolls with the text: pinned, a large title left no room for
                the conditions themselves (#1541). */}
            <AppText
              variant="h2"
              color={theme.text}
              style={styles.title}
              accessibilityRole="header"
            >
              Conditions générales d'utilisation
            </AppText>
            <AppText
              variant="caption"
              color={theme.textSecondary}
              style={styles.updatedAt}
            >
              Dernière mise à jour : {cgu.updatedAt}
            </AppText>
            {cgu.sections.map((section, index) => (
              <View key={index} style={styles.section}>
                {section.heading ? (
                  <AppText
                    variant="h3"
                    color={theme.text}
                    style={styles.sectionHeading}
                    accessibilityRole="header"
                  >
                    {section.heading}
                  </AppText>
                ) : null}
                <AppText variant="body" color={theme.textSecondary}>
                  {section.body}
                </AppText>
              </View>
            ))}
          </ScrollView>

          <AppButton
            title="J'accepte les conditions"
            onPress={handleAccept}
            testID="cgu-accept-button"
            accessibilityLabel="Accepter les conditions générales d'utilisation"
            accessibilityHint="Enregistre votre acceptation et ferme la fenêtre"
          />
          <AppButton
            title="Refuser"
            variant="secondary"
            onPress={handleDecline}
            style={styles.decline}
            testID="cgu-decline-button"
            accessibilityLabel="Refuser les conditions générales d'utilisation"
            accessibilityHint={
              isGuest
                ? "Revient à l'écran de connexion"
                : "Vous déconnecte et revient à l'écran de connexion"
            }
          />
        </View>
      </View>
    </AppModal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.55)",
    justifyContent: "flex-end",
  },
  card: {
    maxHeight: "88%",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
  },
  title: { marginBottom: 4 },
  updatedAt: { marginBottom: 14 },
  decline: { marginTop: 8 },
  scroll: { marginBottom: 14 },
  scrollContent: { paddingBottom: 8 },
  section: { marginBottom: 14 },
  sectionHeading: { marginBottom: 4 },
});
