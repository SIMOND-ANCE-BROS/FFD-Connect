import React from "react";
import {
  Modal,
  Platform,
  StyleSheet,
  View,
  type ModalProps,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

/** Keeps its content between the system bars on the sides, dimmed beneath. */
const SideInsets = ({ children }: { children: React.ReactNode }) => {
  const { left, right } = useSafeAreaInsets();
  return (
    <View style={styles.fill}>
      <View style={[styles.strip, styles.stripLeft, { width: left }]} />
      <View style={[styles.strip, styles.stripRight, { width: right }]} />
      {/* Margins, not padding: an absolute child would ignore a padding. */}
      <View
        style={[styles.fill, { marginLeft: left, marginRight: right }]}
        testID="app-modal-side-insets"
      >
        {children}
      </View>
    </View>
  );
};

/**
 * React Native's `Modal`, for the transparent dialogs and bottom sheets of the
 * app. On Android, a phone held sideways has its navigation bar on the side:
 * the app window stops before it, a modal window runs under it, which hid the
 * close buttons (#1416). The insets are therefore measured in the modal's own
 * window, not inherited from the app. iOS phones stay in portrait.
 */
export const AppModal = ({ children, ...props }: ModalProps) => (
  <Modal {...props}>
    {Platform.OS === "android" ? (
      <SafeAreaProvider>
        <SideInsets>{children}</SideInsets>
      </SafeAreaProvider>
    ) : (
      children
    )}
  </Modal>
);

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: {
    position: "absolute",
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  stripLeft: { left: 0 },
  stripRight: { right: 0 },
});
