import React from "react";
import { Platform, StyleSheet, View, type ViewProps } from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";

/**
 * iOS draws a page sheet clear of the system bars by itself, except the notch
 * of an iPhone held sideways, where the sheet fills the screen (#22).
 */
const PaddedView = ({ style, ...props }: ViewProps) => {
  const { top, bottom, left, right } = useSafeAreaInsets();
  return (
    <View
      {...props}
      style={[
        styles.fill,
        style,
        { paddingLeft: left, paddingRight: right },
        Platform.OS === "android" && {
          paddingTop: top,
          paddingBottom: bottom,
        },
      ]}
    />
  );
};

/**
 * Root view of a `pageSheet` modal. Android ignores the presentation style and
 * fills the screen, under the status bar and the navigation bar (which is on
 * the side when the phone is). The insets are measured in the modal's own
 * window: those of the app behind it can differ (#1416).
 */
export const SheetView = (props: ViewProps) => (
  <SafeAreaProvider>
    <PaddedView {...props} />
  </SafeAreaProvider>
);

const styles = StyleSheet.create({ fill: { flex: 1 } });
