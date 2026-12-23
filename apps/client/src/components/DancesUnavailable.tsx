import React from "react";
import { useTheme } from "../context/ThemeContext";
import { AppText } from "./AppText";

/** Shown instead of the dance choices until the catalog was loaded once. */
export const DancesUnavailable = () => {
  const { theme } = useTheme();
  return (
    <AppText variant="caption" color={theme.textSecondary}>
      Les danses s&apos;afficheront dès que l&apos;application sera connectée à
      internet.
    </AppText>
  );
};
