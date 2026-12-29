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
import { useWindowSides } from "./WindowSides";

/** Keeps its content between the system bars on the sides, dimmed beneath. */
const Sides = ({
  left,
  right,
  children,
}: {
  left: number;
  right: number;
  children: React.ReactNode;
}) => (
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

const AndroidSides = ({ children }: { children: React.ReactNode }) => {
  const { left, right } = useSafeAreaInsets();
  return (
    <Sides left={left} right={right}>
      {children}
    </Sides>
  );
};

/** Without it, iOS turns the screen upright to show a modal. */
export const MODAL_ORIENTATIONS: ModalProps["supportedOrientations"] = [
  "portrait",
  "portrait-upside-down",
  "landscape-left",
  "landscape-right",
];

/**
 * React Native's `Modal`, for the transparent dialogs and bottom sheets of the
 * app. On Android, a phone held sideways has its navigation bar on the side:
 * the app window stops before it, a modal window runs under it, which hid the
 * close buttons (#1416). The insets are therefore measured in the modal's own
 * window, not inherited from the app. On iOS the modal window is the size of
 * the app's: its real sides are known beforehand (#22).
 */
export const AppModal = ({ children, ...props }: ModalProps) => {
  const sides = useWindowSides();
  return (
    <Modal supportedOrientations={MODAL_ORIENTATIONS} {...props}>
      {Platform.OS === "android" ? (
        <SafeAreaProvider>
          <AndroidSides>{children}</AndroidSides>
        </SafeAreaProvider>
      ) : (
        <Sides {...sides}>{children}</Sides>
      )}
    </Modal>
  );
};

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
