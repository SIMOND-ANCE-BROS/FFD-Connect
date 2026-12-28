import React, { useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  StyleSheet,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";
import { useSensitiveScreen } from "../../../hooks/useSensitiveScreen";

interface PartnerScreenProps {
  title: string;
  onBack: () => void;
  right?: React.ReactNode;
  /** Height the content must leave free under the pinned header. */
  children: (headerHeight: number) => React.ReactNode;
}

/** Frame shared by the partner search screens. */
export function PartnerScreen({
  title,
  onBack,
  right,
  children,
}: PartnerScreenProps) {
  // Photos and private messages: no Sentry screenshot.
  useSensitiveScreen();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 68);
  return (
    <SafeAreaView
      style={[styles.fill, { backgroundColor: theme.background }]}
      edges={["left", "right", "bottom"]}
    >
      <StatusBar barStyle={theme.statusBarStyle} />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.fill}
      >
        {children(headerH)}
      </KeyboardAvoidingView>
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title={title}
        onHeightChange={setHeaderH}
        left={<BackButton onPress={onBack} />}
        right={right}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
