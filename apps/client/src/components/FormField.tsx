import React from "react";
import { StyleSheet, TextInput } from "react-native";
import type { AppTheme } from "../context/ThemeContext";
import { AppText } from "./AppText";

interface FormFieldProps extends React.ComponentProps<typeof TextInput> {
  theme: AppTheme;
  label: string;
  hint: string;
}

/** Labelled text field of a short form. */
export function FormField({
  theme,
  label,
  hint,
  style,
  ...props
}: FormFieldProps) {
  return (
    <>
      <AppText
        variant="caption"
        style={{ color: theme.textSecondary }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={hint}
        placeholderTextColor={theme.placeholder}
        style={[
          styles.input,
          { borderColor: theme.border, color: theme.text },
          style,
        ]}
        {...props}
      />
    </>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontFamily: "DMSans-Regular",
    fontSize: 16,
    marginTop: 4,
    marginBottom: 12,
  },
});
