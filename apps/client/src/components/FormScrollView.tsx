import React from "react";
import { StyleSheet } from "react-native";
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewProps,
  type KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";
import { KEYBOARD_TOOLBAR_SPACE } from "./keyboardSpace";

interface FormScrollViewProps extends Omit<
  KeyboardAwareScrollViewProps,
  "bottomOffset"
> {
  /** Height to keep visible under the focused field, e.g. a submit button. */
  roomBelowField?: number;
  ref?: React.Ref<KeyboardAwareScrollViewRef>;
}

/**
 * Scrolling page with text fields: the focused field is brought above the
 * keyboard and its toolbar. Not to be wrapped in a KeyboardAvoidingView.
 */
export function FormScrollView({
  roomBelowField = 16,
  style,
  ...props
}: FormScrollViewProps) {
  return (
    <KeyboardAwareScrollView
      bottomOffset={KEYBOARD_TOOLBAR_SPACE + roomBelowField}
      keyboardShouldPersistTaps="handled"
      style={[styles.fill, style]}
      {...props}
    />
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
