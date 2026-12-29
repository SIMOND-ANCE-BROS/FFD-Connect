import React from "react";
import { useWindowDimensions } from "react-native";
import { AppText } from "./AppText";

/** Text scale from which one line cuts most competition and track names. */
const WRAP_FROM_SCALE = 1.3;

/**
 * Name of a list row: one line, or up to three with a large system text size,
 * where one line would only show the first word (#22).
 */
export const WrappingText = (props: React.ComponentProps<typeof AppText>) => {
  const { fontScale } = useWindowDimensions();
  return (
    <AppText {...props} numberOfLines={fontScale >= WRAP_FROM_SCALE ? 3 : 1} />
  );
};
