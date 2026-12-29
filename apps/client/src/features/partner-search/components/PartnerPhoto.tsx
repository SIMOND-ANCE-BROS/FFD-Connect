import { UserRound } from "lucide-react-native";
import React from "react";
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useTheme } from "../../../context/ThemeContext";
import { usePartnerPhoto } from "../hooks/usePartnerSearch";

interface PartnerPhotoProps {
  /** Without it, or when it cannot be read, a neutral figure is shown. */
  photoId: string | undefined;
  label: string;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
}

/** Photo of a profile, read by the authenticated client. */
export function PartnerPhoto({
  photoId,
  label,
  iconSize = 72,
  style,
}: PartnerPhotoProps) {
  const { theme } = useTheme();
  const photo = usePartnerPhoto(photoId);
  return (
    <View
      style={[styles.box, { backgroundColor: theme.border }, style]}
      accessible
      accessibilityRole="image"
      accessibilityLabel={photo.data ? label : `${label}, pas de photo`}
      accessibilityHint="Photo du profil"
    >
      {photo.data ? (
        <Image
          source={{ uri: photo.data }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : photo.isLoading ? (
        <ActivityIndicator color={theme.primary} />
      ) : (
        <UserRound size={iconSize} color={theme.textSecondary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { alignItems: "center", justifyContent: "center", overflow: "hidden" },
});
