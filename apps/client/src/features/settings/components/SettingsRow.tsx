import { ChevronRight, type LucideIcon } from "lucide-react-native";
import React, { type RefObject } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import { AppText } from "../../../components/AppText";
import type { AppTheme } from "../../../context/ThemeContext";
import { styles } from "./settings.styles";

interface SettingsGroupProps {
  theme: AppTheme;
  title?: string;
  children: React.ReactNode;
}

/** Titled card holding the rows of one subject. */
export const SettingsGroup = ({
  theme,
  title,
  children,
}: SettingsGroupProps) => (
  <>
    {title ? (
      <View style={styles.sectionTitleContainer}>
        <AppText
          variant="caption"
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: theme.textSecondary }]}
        >
          {title}
        </AppText>
      </View>
    ) : null}
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      {children}
    </View>
  </>
);

interface SettingsRowProps {
  theme: AppTheme;
  icon: LucideIcon;
  label: string;
  /** Second line: what is behind the row, or its current state. */
  detail?: string;
  onPress: () => void;
  accessibilityHint: string;
  testID: string;
  /** First row of its card: no line above. */
  first?: boolean;
  /** Destructive action. */
  danger?: boolean;
  /** Acts on the spot instead of opening something: no chevron. */
  action?: boolean;
  busy?: boolean;
  /** Extra content before the chevron (a counter…). */
  right?: React.ReactNode;
  /** Spoken instead of the label and detail. */
  accessibilityLabel?: string;
  /** Receives the screen-reader focus back when what it opened closes. */
  rowRef?: RefObject<ViewInstance | null>;
}

/** One tappable line of the settings. */
export const SettingsRow = ({
  theme,
  icon: Icon,
  label,
  detail,
  onPress,
  accessibilityHint,
  testID,
  first = false,
  danger = false,
  action = false,
  busy = false,
  right,
  accessibilityLabel,
  rowRef,
}: SettingsRowProps) => {
  const tint = danger ? theme.dangerText : theme.primary;
  return (
    <TouchableOpacity
      ref={rowRef}
      accessibilityRole="button"
      accessibilityLabel={
        accessibilityLabel ?? (detail ? `${label}, ${detail}` : label)
      }
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: busy, busy }}
      disabled={busy}
      onPress={onPress}
      testID={testID}
      style={[
        styles.row,
        local.row,
        !first && styles.borderTop,
        !first && { borderTopColor: theme.border },
      ]}
    >
      <View style={[styles.rowLeft, styles.rowLeftFlexible]}>
        <View style={[styles.iconBox, { backgroundColor: `${tint}1A` }]}>
          <Icon size={20} color={tint} />
        </View>
        <View style={styles.rowTextContent}>
          <AppText
            variant="body"
            style={[
              styles.rowLabel,
              { color: danger ? theme.dangerText : theme.text },
            ]}
          >
            {label}
          </AppText>
          {detail ? (
            <AppText variant="caption" color={theme.textSecondary}>
              {detail}
            </AppText>
          ) : null}
        </View>
      </View>
      <View style={styles.rowRight}>
        {right}
        {busy ? (
          <ActivityIndicator size="small" color={theme.primary} />
        ) : action ? null : (
          <ChevronRight size={16} color={theme.textSecondary} />
        )}
      </View>
    </TouchableOpacity>
  );
};

const local = StyleSheet.create({ row: { minHeight: 56 } });
