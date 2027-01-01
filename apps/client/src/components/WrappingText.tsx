import React from "react";
import { useWindowDimensions } from "react-native";
import { AppText } from "./AppText";

/** Text scale from which one line cuts most competition and track names. */
export const WRAP_FROM_SCALE = 1.3;

const WRAPPING_TEXT_MAX_SCALE = 2;

/**
 * Name of a list row: one line, or up to three with a large system text size,
 * where one line would only show the first word (#22). Text stops growing at
 * 200 %, the size WCAG asks for: beyond, a long word no longer fits its line.
 */
export const WrappingText = ({
  maxLines = 3,
  ...props
}: React.ComponentProps<typeof AppText> & { maxLines?: number }) => {
  const { fontScale } = useWindowDimensions();
  return (
    <AppText
      maxFontSizeMultiplier={WRAPPING_TEXT_MAX_SCALE}
      {...props}
      numberOfLines={fontScale >= WRAP_FROM_SCALE ? maxLines : 1}
    />
  );
};
