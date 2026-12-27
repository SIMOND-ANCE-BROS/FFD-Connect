import React, { useRef, useState } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { AppModal } from "../../../components/AppModal";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { DialogKeyboardView } from "../../../components/DialogKeyboardView";
import type { AppTheme } from "../../../context/ThemeContext";
import type { PartnerRequestCreatedDto } from "../../../services/api/partner-request-api";
import { announce } from "../../../utils/announce";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";

/** No-break space (U+00A0) before « : », never alone at a line start. */
export const PARTNER_REQUEST_FORM_COPY = {
  TITLE: "Demander l'ajout de mon partenaire",
  EXPLANATION:
    "Saisissez le numéro de licence exact de votre partenaire. Il devra d'abord confirmer la demande, puis votre club la validera. Son nom s'affichera ici une fois qu'il aura accepté. Si vous êtes majeur et votre partenaire mineur, il ne sera pas prévenu : demandez à votre club de déclarer le couple.",
  INPUT_LABEL: "Numéro de licence du partenaire",
  SUBMIT: "Envoyer la demande",
  SENT_TITLE: "Demande envoyée",
  SENT_MESSAGE:
    "Si ce numéro correspond à un licencié, il recevra votre demande et vous serez prévenu de sa réponse. Si vous êtes majeur et votre partenaire mineur, adressez-vous à votre club, qui déclare le couple.",
} as const;

interface PartnerRequestModalProps {
  theme: AppTheme;
  visible: boolean;
  onClose: () => void;
  onSubmit: (licenseNumber: string) => Promise<PartnerRequestCreatedDto>;
}

/**
 * Couple request form (#875): the partner is designated by their exact
 * licence number only. Whether the number exists is never revealed: the
 * confirmation repeats the typed number, nothing else.
 */
export function PartnerRequestModal({
  theme,
  visible,
  onClose,
  onSubmit,
}: PartnerRequestModalProps) {
  const [licenseNumber, setLicenseNumber] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState<PartnerRequestCreatedDto | null>(null);
  // Synchronous guard: `submitting` is render state, so the button and the
  // keyboard « Envoyer » pressed in the same frame would both pass it.
  const inFlight = useRef(false);

  const close = () => {
    setLicenseNumber("");
    setError(null);
    setSent(null);
    onClose();
  };

  const submit = async () => {
    const number = licenseNumber.trim();
    if (!number || inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const created = await onSubmit(number);
      setSent(created);
      announce(PARTNER_REQUEST_FORM_COPY.SENT_TITLE);
    } catch (e: unknown) {
      const message =
        e instanceof Error && e.message
          ? e.message
          : ERROR_MESSAGES.OPERATION_FAILED;
      setError(message);
      announce(message);
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AppModal
      visible={visible}
      transparent
      animationType="fade"
      // Android back button closes it, like « Fermer ».
      onRequestClose={close}
    >
      <View style={styles.overlay}>
        <DialogKeyboardView>
          <View
            style={[styles.box, { backgroundColor: theme.surface }]}
            accessibilityViewIsModal
            onAccessibilityEscape={close}
          >
            {sent ? (
              <>
                <AppText
                  variant="h3"
                  accessibilityRole="header"
                  style={[styles.mb8, { color: theme.text }]}
                >
                  {PARTNER_REQUEST_FORM_COPY.SENT_TITLE}
                </AppText>
                <AppText
                  variant="body"
                  testID="partner-request-sent-number"
                  style={[styles.mb8, { color: theme.text }]}
                >
                  {`Numéro de licence : ${sent.partnerLicenseNumber}`}
                </AppText>
                <AppText
                  variant="caption"
                  style={{ color: theme.textSecondary }}
                >
                  {PARTNER_REQUEST_FORM_COPY.SENT_MESSAGE}
                </AppText>
                <View style={styles.actions}>
                  <AppButton
                    title="Fermer"
                    onPress={close}
                    testID="partner-request-close"
                  />
                </View>
              </>
            ) : (
              <>
                <AppText
                  variant="h3"
                  accessibilityRole="header"
                  style={[styles.mb8, { color: theme.text }]}
                >
                  {PARTNER_REQUEST_FORM_COPY.TITLE}
                </AppText>
                <AppText
                  variant="caption"
                  style={[styles.mb16, { color: theme.textSecondary }]}
                >
                  {PARTNER_REQUEST_FORM_COPY.EXPLANATION}
                </AppText>
                <TextInput
                  testID="partner-request-license-input"
                  value={licenseNumber}
                  onChangeText={(text) => {
                    setLicenseNumber(text);
                    if (error) setError(null);
                  }}
                  placeholder={PARTNER_REQUEST_FORM_COPY.INPUT_LABEL}
                  placeholderTextColor={theme.textSecondary}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  maxLength={32}
                  returnKeyType="send"
                  onSubmitEditing={() => {
                    submit().catch(() => {});
                  }}
                  style={[
                    styles.input,
                    {
                      borderColor: error ? theme.dangerText : theme.border,
                      color: theme.text,
                    },
                  ]}
                  accessibilityLabel={PARTNER_REQUEST_FORM_COPY.INPUT_LABEL}
                  accessibilityHint="Numéro exact, tel qu'il figure sur sa licence"
                />
                {error ? (
                  <AppText
                    variant="caption"
                    testID="partner-request-error"
                    accessibilityLiveRegion="polite"
                    style={[styles.mt8, { color: theme.dangerText }]}
                  >
                    {error}
                  </AppText>
                ) : null}
                <View style={styles.actions}>
                  <AppButton
                    variant="secondary"
                    title="Annuler"
                    onPress={close}
                  />
                  <AppButton
                    title={PARTNER_REQUEST_FORM_COPY.SUBMIT}
                    testID="partner-request-submit"
                    loading={submitting}
                    disabled={!licenseNumber.trim() || submitting}
                    onPress={() => {
                      submit().catch(() => {});
                    }}
                    accessibilityHint="Envoie la demande à votre partenaire"
                  />
                </View>
              </>
            )}
          </View>
        </DialogKeyboardView>
      </View>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  box: { width: "100%", maxWidth: 400, borderRadius: 16, padding: 24 },
  input: {
    padding: 12,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 16,
  },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 24,
  },
  mb8: { marginBottom: 8 },
  mb16: { marginBottom: 16 },
  mt8: { marginTop: 8 },
});
