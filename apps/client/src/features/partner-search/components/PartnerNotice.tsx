import type { LucideIcon } from "lucide-react-native";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";

interface PartnerNoticeProps {
  Icon: LucideIcon;
  title: string;
  text: string;
  action?: { title: string; onPress: () => void };
  testID: string;
}

/** What the screen has to say when there is nothing to show. */
export function PartnerNotice({
  Icon,
  title,
  text,
  action,
  testID,
}: PartnerNoticeProps) {
  const { theme } = useTheme();
  return (
    <View style={styles.box} testID={testID}>
      <Icon size={48} color={theme.primary} />
      <AppText variant="h2" align="center" accessibilityRole="header">
        {title}
      </AppText>
      <AppText variant="body" align="center" color={theme.textSecondary}>
        {text}
      </AppText>
      {action && (
        <AppButton
          title={action.title}
          onPress={action.onPress}
          testID={`${testID}-action`}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", gap: 12, padding: 24 },
});
