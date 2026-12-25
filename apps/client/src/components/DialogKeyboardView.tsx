import React from "react";
import { KeyboardAvoidingView, Platform, StyleSheet } from "react-native";

/**
 * Centres a dialog card in the space left above the iOS keyboard, so that its
 * buttons stay reachable while a field has the focus.
 *
 * Goes inside the full-screen overlay, around the card only: the dimmed
 * background keeps covering the screen behind the keyboard, and touches beside
 * the card still reach the backdrop underneath (`box-none`).
 */
export function DialogKeyboardView({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      pointerEvents="box-none"
      style={styles.fill}
      testID="dialog-keyboard-view"
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    width: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
});
