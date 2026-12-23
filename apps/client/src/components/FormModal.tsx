import React, { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { ERROR_MESSAGES } from "../constants/errorMessages";
import type { AppTheme } from "../context/ThemeContext";
import { announce } from "../utils/announce";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";

interface FormModalProps {
  theme: AppTheme;
  title: string;
  submitTitle: string;
  submitDisabled?: boolean;
  /** Runs the action; its error message is shown and the form stays open. */
  onSubmit: () => Promise<unknown>;
  onClose: () => void;
  /** Destructive action, next to « Annuler ». */
  destructive?: { title: string; onPress: () => void };
  testID: string;
  children: React.ReactNode;
}

/**
 * Short form in a dialog. Mount it only while open, so that its fields start
 * from the item being edited.
 */
export function FormModal({
  theme,
  title,
  submitTitle,
  submitDisabled = false,
  onSubmit,
  onClose,
  destructive,
  testID,
  children,
}: FormModalProps) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous guard: two taps in the same frame would both see the state.
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit();
      onClose();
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
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View
          style={[styles.box, { backgroundColor: theme.surface }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID={testID}
        >
          <ScrollView keyboardShouldPersistTaps="handled">
            <AppText
              variant="h3"
              accessibilityRole="header"
              style={[styles.title, { color: theme.text }]}
            >
              {title}
            </AppText>
            {children}
            {error ? (
              <AppText
                variant="caption"
                testID={`${testID}-error`}
                accessibilityLiveRegion="polite"
                style={{ color: theme.dangerText }}
              >
                {error}
              </AppText>
            ) : null}
            <View style={styles.actions}>
              {destructive && (
                <AppButton
                  variant="outline"
                  size="compact"
                  title={destructive.title}
                  disabled={submitting}
                  onPress={destructive.onPress}
                  testID={`${testID}-destructive`}
                  accessibilityHint="Demande une confirmation"
                />
              )}
              <AppButton
                variant="secondary"
                size="compact"
                title="Annuler"
                onPress={onClose}
                accessibilityHint="Ferme sans enregistrer"
              />
              <AppButton
                size="compact"
                title={submitTitle}
                loading={submitting}
                disabled={submitDisabled || submitting}
                onPress={() => {
                  submit().catch(() => {});
                }}
                testID={`${testID}-submit`}
                accessibilityHint="Enregistre et ferme"
              />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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
  box: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "90%",
    borderRadius: 16,
    padding: 20,
  },
  title: { marginBottom: 16 },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 16,
  },
});
