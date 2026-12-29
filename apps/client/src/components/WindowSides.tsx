import React, { createContext, useContext } from "react";
import { Platform, StyleSheet, View, type ViewProps } from "react-native";

interface Sides {
  left: number;
  right: number;
}

/**
 * Space taken on the sides of the app window by the notch of an iPhone held
 * sideways (#22). `TopBannersLayout` keeps the app clear of it once and for
 * all, and the screens see side insets of 0. What is drawn over the app
 * (modals) reads the real values here.
 */
export const WindowSidesContext = createContext<Sides>({ left: 0, right: 0 });

export const useWindowSides = (): Sides => useContext(WindowSidesContext);

/**
 * `layout` of the screens presented as a modal. iOS draws them over the app,
 * outside its margins; Android keeps them inside.
 */
export const ModalScreenSides = ({ style, ...props }: ViewProps) => {
  const { left, right } = useWindowSides();
  return (
    <View
      {...props}
      style={[
        styles.fill,
        style,
        Platform.OS === "ios" && { paddingLeft: left, paddingRight: right },
      ]}
    />
  );
};

const styles = StyleSheet.create({ fill: { flex: 1 } });
