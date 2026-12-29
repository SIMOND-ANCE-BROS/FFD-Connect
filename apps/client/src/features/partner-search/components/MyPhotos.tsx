import * as ImagePicker from "expo-image-picker";
import { Plus, X } from "lucide-react-native";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import type { PartnerSearchOwnPhotoDto } from "../../../services/api/partner-search-api";
import { announce } from "../../../utils/announce";
import {
  AVATAR_MAX_DIMENSION,
  compressPickedImage,
} from "../../../utils/compressImage";
import { useMyPartnerProfileActions } from "../hooks/usePartnerSearch";
import { MAX_PHOTOS, PHOTO_STATUS_LABELS } from "../utils/partnerSearchCopy";
import { PartnerPhoto } from "./PartnerPhoto";

/** My photos, each one checked by a person before anybody sees it. */
export function MyPhotos({ photos }: { photos: PartnerSearchOwnPhotoDto[] }) {
  const { theme } = useTheme();
  const { addPhoto, removePhoto } = useMyPartnerProfileActions();
  const [error, setError] = useState<string | null>(null);
  const busy = addPhoto.isPending || removePhoto.isPending;
  const kept = photos.filter(({ status }) => status !== "REJECTED");

  const fail = (message: string) => {
    setError(message);
    announce(message);
  };

  const add = async () => {
    setError(null);
    const { granted } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!granted) {
      fail(
        "L'accès à vos photos est refusé. Autorisez-le dans les réglages de votre téléphone.",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
    });
    if (result.canceled || !result.assets[0]?.uri) return;
    const { uri } = await compressPickedImage(
      result.assets[0],
      AVATAR_MAX_DIMENSION,
    );
    await addPhoto.mutateAsync(uri);
    announce("Photo envoyée, elle va être vérifiée");
  };

  const remove = (id: string) =>
    Alert.alert("Supprimer cette photo ?", undefined, [
      { text: "Annuler", style: "cancel" },
      {
        text: "Supprimer",
        style: "destructive",
        onPress: () => {
          setError(null);
          removePhoto.mutateAsync(id).catch((e: Error) => fail(e.message));
        },
      },
    ]);

  return (
    <View style={styles.box}>
      <AppText variant="h3" accessibilityRole="header">
        Mes photos
      </AppText>
      <View style={styles.row}>
        {photos.map(({ id, status }, index) => (
          <View key={id} style={styles.item}>
            <PartnerPhoto
              // The file of a refused photo is erased.
              photoId={status === "REJECTED" ? undefined : id}
              label={`Ma photo ${index + 1}, ${PHOTO_STATUS_LABELS[status].toLowerCase()}`}
              iconSize={40}
              style={styles.photo}
            />
            <AppText
              variant="caption"
              align="center"
              color={
                status === "APPROVED"
                  ? theme.successText
                  : status === "REJECTED"
                    ? theme.dangerText
                    : theme.textSecondary
              }
            >
              {PHOTO_STATUS_LABELS[status]}
            </AppText>
            <TouchableOpacity
              onPress={() => remove(id)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`Supprimer ma photo ${index + 1}`}
              accessibilityHint="Demande une confirmation"
              accessibilityState={{ disabled: busy }}
              testID={`partner-photo-remove-${id}`}
              hitSlop={8}
              style={[styles.remove, { backgroundColor: theme.mutedFill }]}
            >
              <X size={18} color={theme.onMuted} />
            </TouchableOpacity>
          </View>
        ))}
        {kept.length < MAX_PHOTOS && (
          <TouchableOpacity
            onPress={() => {
              add().catch((e: unknown) =>
                fail(
                  e instanceof Error
                    ? e.message
                    : "Impossible d'ouvrir vos photos. Réessayez.",
                ),
              );
            }}
            disabled={busy}
            accessibilityRole="button"
            accessibilityLabel="Ajouter une photo"
            accessibilityHint="Ouvre vos photos"
            accessibilityState={{ disabled: busy, busy: addPhoto.isPending }}
            testID="partner-photo-add"
            style={[
              styles.item,
              styles.photo,
              styles.add,
              { borderColor: theme.primary },
            ]}
          >
            {addPhoto.isPending ? (
              <ActivityIndicator color={theme.primary} />
            ) : (
              <Plus size={28} color={theme.primary} />
            )}
          </TouchableOpacity>
        )}
      </View>
      {error && (
        <AppText
          variant="caption"
          color={theme.dangerText}
          accessibilityLiveRegion="polite"
          testID="partner-photo-error"
        >
          {error}
        </AppText>
      )}
      <AppText variant="caption">
        Vous seul sur la photo, sans enfant ni autre personne. Chaque photo est
        vérifiée avant d'être visible.
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 12 },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  item: { width: 100, gap: 4 },
  photo: { width: 100, height: 126, borderRadius: 12 },
  add: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderStyle: "dashed",
  },
  remove: {
    position: "absolute",
    top: 4,
    right: 4,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
});
