import React, { useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
} from "react-native";
import { AppModal } from "./AppModal";
import { ERROR_MESSAGES } from "../constants/errorMessages";
import type { AppTheme } from "../context/ThemeContext";
import { announce } from "../utils/announce";
import { AppButton } from "./AppButton";
import { AppText } from "./AppText";

/** Kept free under the focused field. */
const FIELD_MARGIN = 12;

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

  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const content = useRef<React.ComponentRef<typeof View>>(null);

  // The dialog shrinks when the keyboard opens. Android then scrolls to the
  // focused field by itself; iOS leaves it below the fold.
  const revealFocusedField = ({ nativeEvent }: LayoutChangeEvent) => {
    const viewport = nativeEvent.layout.height;
    if (!content.current) return;
    TextInput.State.currentlyFocusedInput()?.measureLayout(
      content.current,
      (_x, y, _width, height) =>
        scroll.current?.scrollTo({
          y: Math.max(0, y + height + FIELD_MARGIN - viewport),
          animated: false,
        }),
    );
  };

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
    <AppModal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding">
        <View
          style={[styles.box, { backgroundColor: theme.surface }]}
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          testID={testID}
        >
          <ScrollView
            ref={scroll}
            style={styles.scroll}
            keyboardShouldPersistTaps="handled"
            onLayout={revealFocusedField}
            testID={`${testID}-scroll`}
          >
            <View ref={content} collapsable={false}>
              <AppText
                variant="h3"
                accessibilityRole="header"
                style={[styles.title, { color: theme.text }]}
              >
                {title}
              </AppText>
              {children}
            </View>
          </ScrollView>
          {/* Out of the scrolling part: always reachable with the keyboard open. */}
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
              variant="ghost"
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
        </View>
      </KeyboardAvoidingView>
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
  box: {
    width: "100%",
    maxWidth: 440,
    maxHeight: "90%",
    borderRadius: 16,
    padding: 20,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  title: { marginBottom: 16 },
  actions: {
    flexDirection: "row",
    justifyContent: "flex-end",
    flexWrap: "wrap",
    gap: 12,
    marginTop: 16,
  },
});
