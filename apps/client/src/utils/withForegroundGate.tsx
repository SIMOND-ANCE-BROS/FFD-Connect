import React, { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

/**
 * True when iOS launched the app out of the user's sight. Any other state,
 * including an unknown one at cold start, counts as visible: never hide the
 * app by mistake.
 */
const isBackgroundLaunch = (): boolean =>
  Platform.OS === "ios" && AppState.currentState === "background";

/**
 * Keeps `Root` unmounted while iOS runs the app in the background without it
 * ever having been opened (#40): a data-only push only needs the handler that
 * index.js registers at module scope, not the whole React tree.
 *
 * The gate opens on the first foreground state and never closes again, so an
 * app opened after such a launch always shows its UI, and one sent to the
 * background keeps its tree.
 *
 * Decided in JS rather than from React Native Firebase's `isHeadless` launch
 * prop: under the UIKit scene life cycle (iOS 27 SDK) the AppDelegate no longer
 * starts React Native, and a scene does not receive the remote-notification
 * launch options that prop is computed from.
 */
export function withForegroundGate<P extends object>(
  Root: React.ComponentType<P>,
): React.ComponentType<P> {
  function ForegroundGate(props: P) {
    const [open, setOpen] = useState(() => !isBackgroundLaunch());

    console.error(`[TRIAL] gate open=${open} state=${AppState.currentState}`);

    useEffect(() => {
      if (open) return undefined;
      const sub = AppState.addEventListener("change", (status) => {
        if (status !== "background") setOpen(true);
      });
      // The state may have changed between the first render and this effect.
      if (!isBackgroundLaunch()) setOpen(true);
      return () => sub.remove();
    }, [open]);

    return open ? <Root {...props} /> : null;
  }
  return ForegroundGate;
}
