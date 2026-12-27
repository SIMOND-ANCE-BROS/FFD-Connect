import React, { useMemo } from "react";
import { StyleSheet, View } from "react-native";
import {
  SafeAreaInsetsContext,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { useIsOnline } from "../hooks/useIsOnline";
import { useAuthStore } from "../stores/auth.store";
import { ImpersonationBanner } from "./ImpersonationBanner";
import { OfflineBanner } from "./OfflineBanner";

interface TopBannersLayoutProps {
  children: React.ReactNode;
}

/**
 * Root layout that keeps the global top banners (impersonation #545, offline
 * #416) from masking anything.
 *
 * Both banners used to be absolutely positioned over the whole app, so they
 * hid every screen's header (PinnedHeader / GlassHeader titles, back buttons,
 * header actions). They now sit in the layout flow, stacked above the app,
 * and push it down. The first visible banner absorbs the status-bar inset
 * (the ones below it get 0), and the app below is given a top safe-area inset
 * of 0: every header that pads itself with `useSafeAreaInsets().top` lands
 * right under the banners, and native `SafeAreaView`s compute 0 on their own
 * (they are no longer under the status bar). Bottom/side insets are untouched.
 *
 * The element tree is identical whatever banners are shown, so toggling one
 * never remounts the navigator (navigation state kept).
 * Caveat: a `<Modal>` rendered by a screen inherits the overridden inset. The
 * modals that need the real ones measure them themselves (AppModal, SheetView).
 */
export const TopBannersLayout = ({ children }: TopBannersLayoutProps) => {
  // Visibility is decided here, once, and passed down: the banners never
  // subscribe on their own, so "banner shown" and "top inset zeroed" can't
  // drift apart.
  const impersonating = useAuthStore((s) => s.impersonating);
  const offline = !useIsOnline();
  const insets = useSafeAreaInsets();
  const anyBanner = impersonating || offline;
  const appInsets = useMemo(
    () => (anyBanner ? { ...insets, top: 0 } : insets),
    [anyBanner, insets],
  );

  return (
    <View style={styles.layout}>
      {/* Impersonation always first: it absorbs the status-bar inset. */}
      <ImpersonationBanner visible={impersonating} topInset={insets.top} />
      <OfflineBanner
        visible={offline}
        topInset={impersonating ? 0 : insets.top}
      />
      <View style={styles.layout}>
        <SafeAreaInsetsContext.Provider value={appInsets}>
          {children}
        </SafeAreaInsetsContext.Provider>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  layout: { flex: 1 },
});
