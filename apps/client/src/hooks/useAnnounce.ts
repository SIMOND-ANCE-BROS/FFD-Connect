import { useEffect } from "react";
import { announce } from "../utils/announce";

/**
 * Speaks an inline message when it appears or changes. On iOS neither
 * `accessibilityLiveRegion` (Android only) nor the `alert` role makes
 * VoiceOver read a text that just appeared, so it has to be announced (#22).
 */
export function useAnnounce(message: string | null | undefined): void {
  useEffect(() => {
    announce(message);
  }, [message]);
}
