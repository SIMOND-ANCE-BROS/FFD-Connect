import { Plus } from "lucide-react-native";
import React, { useRef } from "react";
import { StyleSheet, View, ViewStyle, type ViewInstance } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  SharedValue,
  useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "../../../components/AppText";
import { STACKED_CARD_PEEK } from "../../../components/StackedCard";

import { AppTheme } from "../../../context/ThemeContext";
import { LICENSE_CARD_TEXT_MAX_SCALE } from "./license-card/license-card.config";

interface AddLicenseCardProps {
  theme: AppTheme;
  style?: ViewStyle | ViewStyle[];
  pullY: SharedValue<number>;
  onPlusLayout?: (layout: {
    x: number;
    y: number;
    width: number;
    height: number;
  }) => void;
}

export const AddLicenseCard: React.FC<AddLicenseCardProps> = ({
  theme,
  style,
  pullY,
  onPlusLayout,
}) => {
  const iconRef = useRef<ViewInstance>(null);
  const animatedStyle = useAnimatedStyle(() => {
    const scale = interpolate(
      pullY.value,
      [0, 100],
      [1, 1.5],
      Extrapolation.CLAMP,
    );
    const rotate = interpolate(
      pullY.value,
      [0, 100],
      [0, 90],
      Extrapolation.CLAMP,
    );
    return {
      transform: [{ scale }, { rotate: `${rotate}deg` }],
    };
  });

  return (
    <View style={[styles.ghostCard, { backgroundColor: theme.surface }, style]}>
      <View
        style={[
          styles.ghostHeader,
          theme.dark ? styles.ghostHeaderDark : styles.ghostHeaderLight,
        ]}
      >
        <Animated.View
          ref={iconRef}
          onLayout={() => {
            if (iconRef.current?.measureInWindow) {
              iconRef.current.measureInWindow((x, y, width, height) => {
                onPlusLayout?.({ x, y, width, height });
              });
            }
          }}
          style={[
            styles.ghostIconBox,
            { backgroundColor: theme.colors.ffdBlue },
            animatedStyle,
          ]}
        >
          <Plus size={24} color="white" />
        </Animated.View>
        <View style={styles.ghostTitle}>
          <AppText
            maxFontSizeMultiplier={LICENSE_CARD_TEXT_MAX_SCALE}
            variant="h3"
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[styles.ghostTitleText, { color: theme.text }]}
          >
            Ajouter la licence WDSF
          </AppText>
          <AppText
            maxFontSizeMultiplier={LICENSE_CARD_TEXT_MAX_SCALE}
            variant="caption"
            // textSecondary is below 4.5:1 on this header.
            style={{ color: theme.onDisabled }}
          >
            Tirer pour ajouter
          </AppText>
        </View>
      </View>

      <View style={styles.ghostBody}>
        <AppText
          variant="h1"
          style={[styles.ghostBodyText, { color: theme.text }]}
        >
          WDSF
        </AppText>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  ghostCard: {
    width: "100%",
    height: 280,
    borderRadius: 16,
    overflow: "hidden",
  },
  // Exactly what shows above the front card: nothing in it is cut.
  ghostHeader: {
    height: STACKED_CARD_PEEK,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
  },
  ghostIconBox: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 15,
  },
  // Fixed-height header: a large title shrinks to one line, two are too tall.
  ghostTitle: { flex: 1 },
  ghostTitleText: { marginBottom: 0 },
  ghostBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    opacity: 0.1,
  },
  ghostBodyText: {
    fontSize: 80,
  },
  ghostHeaderLight: {
    backgroundColor: "#E2E8F0",
  },
  ghostHeaderDark: {
    backgroundColor: "#334155",
  },
});
