import { useCameraPermissions } from "expo-camera";
import { useCallback, useEffect } from "react";
import { AppState, Linking, Platform } from "react-native";

/** An answer faster than this means that the system showed no prompt. */
const NO_PROMPT_MS = 500;

/**
 * Camera permission of a scanner screen, and the one action that gets it
 * (#1539).
 */
export const useCameraAccess = () => {
  const [permission, requestPermission, getPermission] = useCameraPermissions();
  // Not loaded yet: assume the prompt can still be shown.
  const canAskAgain = permission?.canAskAgain ?? true;

  // Allowed in the system settings meanwhile: the screen must follow.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (status) => {
      if (status === "active") getPermission().catch(() => {});
    });
    return () => subscription.remove();
  }, [getPermission]);

  /**
   * Prompt, or the system settings once the prompt is over. Android tells a
   * prompt closed with Back from a final refusal only when asked again, so
   * there the request always goes first.
   */
  const allowCamera = useCallback(async () => {
    if (canAskAgain) {
      await requestPermission();
      return;
    }
    if (Platform.OS === "android") {
      const startedAt = Date.now();
      const answer = await requestPermission();
      const prompted = Date.now() - startedAt >= NO_PROMPT_MS;
      if (answer.granted || prompted) return;
    }
    await Linking.openSettings();
  }, [canAskAgain, requestPermission]);

  return {
    isKnown: permission !== null,
    hasPermission: permission?.granted === true,
    canAskAgain,
    requestPermission,
    allowCamera,
  };
};
