import React, { useState } from "react";
import { ScrollView, StatusBar, StyleSheet } from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";

interface SettingsPageLayoutProps {
  title: string;
  onBack: () => void;
  testID: string;
  children: React.ReactNode;
}

/** Frame of a settings sub-page: title, back button, scrolling content. */
export const SettingsPageLayout = ({
  title,
  onBack,
  testID,
  children,
}: SettingsPageLayoutProps) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 56);

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={theme.statusBarStyle} />
      <ScrollView
        testID={testID}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingHorizontal: 20,
          paddingTop: headerH + 8,
          // Room for the mini player, which floats above every screen.
          paddingBottom: insets.bottom + 120,
        }}
      >
        {children}
      </ScrollView>
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title={title}
        onHeightChange={setHeaderH}
        left={<BackButton onPress={onBack} />}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({ container: { flex: 1 } });
