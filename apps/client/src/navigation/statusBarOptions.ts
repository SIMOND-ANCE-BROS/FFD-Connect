import { Platform } from "react-native";

/**
 * Colour of the time on iPhone. There, the open screen of the native stack
 * decides, not `<StatusBar>`: unset, it follows a theme read outside of any
 * view, which becomes the phone's as soon as a keyboard opens. A light app on
 * a dark phone then shows the time in white on white (#1509).
 */
export const statusBarOptions = (background: {
  dark: boolean;
}): { statusBarStyle?: "light" | "dark" } =>
  Platform.OS === "ios"
    ? { statusBarStyle: background.dark ? "light" : "dark" }
    : {};
