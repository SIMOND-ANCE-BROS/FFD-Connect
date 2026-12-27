import { useMemo } from "react";
import { Platform } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

/**
 * Padding of the root view of a `pageSheet` modal. iOS draws such a sheet
 * below the status bar; Android ignores the style and fills the whole screen,
 * under the status and navigation bars (on the side in landscape).
 */
export function useSheetInsets() {
  const { top, bottom, left, right } = useSafeAreaInsets();
  return useMemo(
    () =>
      Platform.OS === "android"
        ? {
            paddingTop: top,
            paddingBottom: bottom,
            paddingLeft: left,
            paddingRight: right,
          }
        : null,
    [top, bottom, left, right],
  );
}
