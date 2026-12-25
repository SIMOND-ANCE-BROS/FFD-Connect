import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useWakeStore } from "../stores/wake.store";
import { AppText } from "./AppText";

/** Past this wait, the backend is most likely starting (30-60 s). */
export const SLOW_LOAD_MS = 6000;

export const SLOW_LOAD_TEXT =
  "C’est plus long que d’habitude : le serveur démarre sans doute, cela peut prendre une minute.";

interface ScreenLoaderProps {
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * First-load loader shared by the list screens (Career, Library): a single
 * centered large ActivityIndicator, same look as the Competitions loader.
 *
 * Hidden while the blocking wake overlay is shown — the overlay has its own
 * spinner, so only one spinner is ever on screen.
 *
 * The overlay only comes up once a request has failed, up to 30 s later: past
 * a few seconds the loader itself says why the wait is long (#1253).
 */
export const ScreenLoader = ({ testID, style }: ScreenLoaderProps) => {
  const { theme } = useTheme();
  const wakeOverlayVisible = useWakeStore((s) => s.waking && s.visible);

  const [slow, setSlow] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => clearTimeout(t);
  }, []);

  if (wakeOverlayVisible) return null;

  return (
    <View testID={testID} style={[styles.loader, style]}>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Chargement"
        accessibilityHint="Le contenu s'affichera dès qu'il sera chargé"
      >
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
      {slow && (
        <AppText
          variant="caption"
          accessibilityLiveRegion="polite"
          color={theme.textSecondary}
          style={styles.slow}
        >
          {SLOW_LOAD_TEXT}
        </AppText>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  loader: {
    paddingVertical: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  slow: { marginTop: 16, paddingHorizontal: 32, textAlign: "center" },
});
