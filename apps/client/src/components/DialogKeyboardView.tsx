import React from "react";
import { KeyboardAvoidingView, StyleSheet } from "react-native";

/**
 * Lays a dialog card (centred) or a bottom sheet (`placement="bottom"`) in the
 * space left above the keyboard, so that its buttons stay reachable while a
 * field has the focus. Android needs it too: the app draws edge to edge, so the
 * system no longer shrinks the window when the keyboard opens.
 *
 * Goes inside the full-screen overlay, around the card only: the dimmed
 * background keeps covering the screen behind the keyboard, and touches beside
 * the card still reach the backdrop underneath (`box-none`).
 */
export function DialogKeyboardView({
  children,
  placement = "center",
}: {
  children: React.ReactNode;
  placement?: "center" | "bottom";
}) {
  return (
    <KeyboardAvoidingView
      behavior="padding"
      pointerEvents="box-none"
      style={[styles.fill, styles[placement]]}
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
  },
  center: {
    justifyContent: "center",
    alignItems: "center",
  },
  bottom: {
    justifyContent: "flex-end",
  },
});
