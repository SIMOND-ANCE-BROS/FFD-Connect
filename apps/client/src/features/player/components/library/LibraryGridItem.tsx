import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { AppText } from "../../../../components/AppText";
import { AppTheme } from "../../../../context/ThemeContext";
import type { DanceSection } from "../../utils/librarySections";
import { libraryStyles as styles } from "./library.styles";

interface LibraryGridItemProps {
  item: DanceSection;
  /** Titles are arriving: what a dance without any title yet says. */
  isLoading: boolean;
  currentTheme: AppTheme;
  isDark: boolean;
  onPress: (item: DanceSection) => void;
}

const countLabel = (item: DanceSection, isLoading: boolean): string => {
  if (!item.isPending) return `${item.data.length} titres`;
  return isLoading ? "Chargement…" : "Titres non chargés";
};

export const LibraryGridItem = React.memo(
  ({
    item,
    isLoading,
    currentTheme,
    isDark,
    onPress,
  }: LibraryGridItemProps) => (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${countLabel(item, isLoading)}`}
      accessibilityHint="Affiche les titres de cette catégorie"
      testID={`library-section-${item.title}`}
      style={[
        styles.gridItem,
        isDark ? styles.gridItemDark : styles.gridItemLight,
      ]}
      onPress={() => onPress(item)}
    >
      <View
        style={[
          styles.gridItemBackground,
          { backgroundColor: currentTheme.primaryFill },
        ]}
      >
        {/* onPrimary ink: black was 2.4:1 on the light theme's blue fill. */}
        <Text style={[styles.gridIcon, { color: currentTheme.onPrimary }]}>
          {item.title.charAt(0)}
        </Text>
      </View>
      <View style={styles.gridContent}>
        <AppText
          variant="body"
          weight="600"
          color={currentTheme.text}
          numberOfLines={1}
        >
          {item.title}
        </AppText>
        <AppText variant="caption" color={currentTheme.textSecondary}>
          {countLabel(item, isLoading)}
        </AppText>
      </View>
    </TouchableOpacity>
  ),
);
