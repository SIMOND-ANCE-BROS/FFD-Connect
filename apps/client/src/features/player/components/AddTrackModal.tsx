import { BlurView } from "expo-blur";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { AppModal } from "../../../components/AppModal";
import { AppText } from "../../../components/AppText";
import { DialogKeyboardView } from "../../../components/DialogKeyboardView";
import { useTheme } from "../../../context/ThemeContext";
import { useMotionEnabled } from "../../../hooks/useReducedMotion";
import { announce } from "../../../utils/announce";
import { BackendService } from "../../../services/BackendService";
import { useLibrary } from "../context/LibraryContext";
import { mpmFromRawBpm } from "@ffd-connect/shared";
import { DancesUnavailable } from "../../../components/DancesUnavailable";
import {
  useDanceCatalogStore,
  useDanceGroups,
} from "../../../stores/danceCatalog.store";
import { dancesOf, tempoUnitOf } from "../../../utils/danceCatalog";

export interface EditableTrack {
  id: string;
  title: string;
  artist: string;
  bpm: number;
  rawBpm?: number;
  style?: string | null;
  filename: string;
}

interface AddTrackModalProps {
  visible: boolean;
  onClose: () => void;
  /** The track to edit (metadata: title/artist/dance/MPM). ADMIN-only — the
   *  affordance is gated in LibraryScreen and the backend enforces ADMIN. */
  editTrack?: EditableTrack | null;
}

/**
 * Éditeur de métadonnées d'une piste (titre / artiste / danse / MPM). L'ancien
 * système d'import (URL YouTube/Spotify → download yt-dlp) a été retiré ; ce
 * modal ne sert plus qu'à modifier une piste existante (admin). La conversion
 * BPM→MPM est conservée pour recalculer le MPM au changement de
 * danse.
 */
export const AddTrackModal = ({
  visible,
  onClose,
  editTrack,
}: AddTrackModalProps) => {
  const { theme: currentTheme, isDark } = useTheme();
  const motionEnabled = useMotionEnabled();
  const { reloadLibrary } = useLibrary();

  const [saving, setSaving] = useState(false);

  // Raw detected BPM, kept so we can recompute the dance-aware MPM live as the
  // user changes the dance (the backend stays authoritative on save).
  const rawBpmRef = useRef(0);

  // Editable fields
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [bpm, setBpm] = useState("");
  const [selectedStyle, setSelectedStyle] = useState("");
  const danceGroups = useDanceGroups();
  // The field shows the unit of the dance; the server always stores MPM.
  const unit = tempoUnitOf(selectedStyle, danceGroups);

  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(20)).current;
  const cardScale = useRef(new Animated.Value(0.98)).current;

  // Tracks whether the user manually edited a field (only edited fields are PATCHed).
  const editedTitleRef = useRef(false);
  const editedArtistRef = useRef(false);
  const editedBpmRef = useRef(false);
  const editedStyleRef = useRef(false);

  useEffect(() => {
    if (visible && !motionEnabled) {
      // Reduce motion: show the card in place, no fade or slide.
      overlayOpacity.setValue(1);
      cardTranslateY.setValue(0);
      cardScale.setValue(1);
    } else if (visible) {
      cardTranslateY.setValue(20);
      cardScale.setValue(0.98);
      Animated.parallel([
        Animated.timing(overlayOpacity, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(cardTranslateY, {
          toValue: 0,
          duration: 220,
          useNativeDriver: true,
        }),
        Animated.timing(cardScale, {
          toValue: 1,
          duration: 220,
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      overlayOpacity.setValue(0);
      cardTranslateY.setValue(20);
      cardScale.setValue(0.98);
    }
  }, [visible, motionEnabled, overlayOpacity, cardTranslateY, cardScale]);

  // Prefill the form from the edited track each time it opens.
  useEffect(() => {
    if (!visible || !editTrack) return;
    rawBpmRef.current = editTrack.rawBpm ?? editTrack.bpm;
    setTitle(editTrack.title);
    setArtist(editTrack.artist);
    setSelectedStyle(editTrack.style ?? "");
    const { groups } = useDanceCatalogStore.getState();
    const { factor } = tempoUnitOf(editTrack.style, groups);
    setBpm(editTrack.bpm ? String(editTrack.bpm * factor) : "");
    editedTitleRef.current = false;
    editedArtistRef.current = false;
    editedBpmRef.current = false;
    editedStyleRef.current = false;
    setSaving(false);
  }, [visible, editTrack]);

  // Recompute the dance-aware MPM shown in the editable field whenever the
  // dance changes — unless the user has manually overridden the tempo.
  const applyAutoMpm = useCallback(
    (dance: string) => {
      if (editedBpmRef.current) return;
      const raw = rawBpmRef.current;
      if (raw <= 0) return;
      // Unknown dance: no MPM rather than the raw BPM shown as one (#338).
      const mpm = mpmFromRawBpm(raw, dance, dancesOf(danceGroups));
      const { factor } = tempoUnitOf(dance, danceGroups);
      setBpm(mpm > 0 ? String(mpm * factor) : "");
    },
    [danceGroups],
  );

  const buildPatch = () => {
    const patch: {
      title?: string;
      artist?: string;
      bpm?: number;
      style?: string;
    } = {};
    if (editedTitleRef.current && title.trim()) patch.title = title.trim();
    if (editedArtistRef.current && artist.trim()) patch.artist = artist.trim();
    if (editedBpmRef.current) {
      const n = parseInt(bpm, 10);
      if (Number.isFinite(n) && n >= 0) {
        patch.bpm = Math.round(n / unit.factor);
      }
    }
    if (selectedStyle) patch.style = selectedStyle;
    return patch;
  };

  const handleSave = async () => {
    if (!editTrack) return;
    const patch = buildPatch();
    setSaving(true);
    // The form is replaced by a spinner: tell the reader what happens.
    announce("Enregistrement");
    try {
      if (Object.keys(patch).length > 0) {
        await BackendService.updateTrack(editTrack.id, patch);
      }
      Alert.alert("Succès", "Musique modifiée.");
      await reloadLibrary();
      onClose();
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Une erreur est survenue";
      Alert.alert("Erreur lors de la modification", message);
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editTrack) return;
    Alert.alert(
      "Supprimer la musique",
      "Cette action est définitive. La musique sera retirée de la bibliothèque pour tout le monde.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Supprimer",
          style: "destructive",
          onPress: () => {
            setSaving(true);
            BackendService.deleteTrack(editTrack.id)
              .then(async () => {
                Alert.alert("Succès", "Musique supprimée.");
                await reloadLibrary();
                onClose();
              })
              .catch((error: unknown) => {
                const message =
                  error instanceof Error
                    ? error.message
                    : "Une erreur est survenue";
                Alert.alert("Erreur lors de la suppression", message);
                setSaving(false);
              });
          },
        },
      ],
    );
  };

  return (
    <AppModal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={onClose}
    >
      <Animated.View style={[styles.overlay, { opacity: overlayOpacity }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fermer l'édition"
          accessibilityHint="Ferme la fenêtre sans enregistrer"
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        >
          <BlurView
            style={StyleSheet.absoluteFill}
            tint={isDark ? "dark" : "light"}
            intensity={20}
            pointerEvents="none"
          />
        </Pressable>
        <DialogKeyboardView>
          <Animated.View
            onAccessibilityEscape={onClose}
            style={[
              styles.container,
              { backgroundColor: currentTheme.surface },
              {
                transform: [
                  { translateY: cardTranslateY },
                  { scale: cardScale },
                ],
              },
            ]}
          >
            <View
              style={[
                styles.header,
                { borderBottomColor: currentTheme.border },
              ]}
            >
              <AppText
                variant="body"
                style={[styles.headerTitle, { color: currentTheme.text }]}
                accessibilityRole="header"
              >
                Modifier la musique
              </AppText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                accessibilityHint="Ferme la fenêtre sans enregistrer"
                onPress={onClose}
                hitSlop={12}
                style={styles.closeButton}
              >
                <AppText
                  variant="body"
                  style={[styles.closeText, { color: currentTheme.text }]}
                >
                  ×
                </AppText>
              </TouchableOpacity>
            </View>

            {saving ? (
              <View style={styles.loadingContent}>
                <ActivityIndicator size="large" color={currentTheme.primary} />
                <AppText
                  variant="body"
                  style={[styles.loadingText, { color: currentTheme.text }]}
                >
                  Enregistrement...
                </AppText>
              </View>
            ) : (
              <ScrollView
                style={styles.scroll}
                contentContainerStyle={styles.scrollContent}
                showsVerticalScrollIndicator
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
              >
                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  Titre
                </AppText>
                <TextInput
                  accessibilityLabel="Titre de la musique"
                  accessibilityHint="Modifiez le titre de la musique"
                  style={[
                    styles.input,
                    isDark ? styles.bgDarkInput : styles.bgLightInput,
                    {
                      color: currentTheme.text,
                      borderColor: currentTheme.border,
                    },
                  ]}
                  testID="add-track-title-input"
                  value={title}
                  onChangeText={(t) => {
                    editedTitleRef.current = true;
                    setTitle(t);
                  }}
                />

                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  Artiste
                </AppText>
                <TextInput
                  accessibilityLabel="Nom de l'artiste"
                  accessibilityHint="Modifiez le nom de l'artiste"
                  style={[
                    styles.input,
                    isDark ? styles.bgDarkInput : styles.bgLightInput,
                    {
                      color: currentTheme.text,
                      borderColor: currentTheme.border,
                    },
                  ]}
                  testID="add-track-artist-input"
                  value={artist}
                  onChangeText={(t) => {
                    editedArtistRef.current = true;
                    setArtist(t);
                  }}
                />

                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  {unit.label} ({unit.name})
                </AppText>
                <TextInput
                  accessibilityLabel={`Cadence en ${unit.label} (${unit.name})`}
                  accessibilityHint={`Modifiez la cadence en ${unit.label}`}
                  style={[
                    styles.input,
                    isDark ? styles.bgDarkInput : styles.bgLightInput,
                    {
                      color: currentTheme.text,
                      borderColor: currentTheme.border,
                    },
                  ]}
                  value={bpm}
                  onChangeText={(t) => {
                    editedBpmRef.current = true;
                    setBpm(t);
                  }}
                  keyboardType="numeric"
                  testID="add-track-bpm-input"
                />

                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityRole="header"
                >
                  Danse
                </AppText>
                {danceGroups.length === 0 && <DancesUnavailable />}
                {danceGroups.map((group) => (
                  <View key={group.code}>
                    <AppText
                      variant="caption"
                      style={[
                        styles.groupLabel,
                        { color: currentTheme.textSecondary },
                      ]}
                    >
                      {group.label}
                    </AppText>
                    <View style={styles.styleGrid}>
                      {group.dances.map(({ code, label: s }) => (
                        <TouchableOpacity
                          accessibilityRole="button"
                          accessibilityLabel={s}
                          accessibilityHint="Choisit cette danse et recalcule la cadence"
                          accessibilityState={{ selected: selectedStyle === s }}
                          testID={`add-track-dance-${s}`}
                          // 44pt target: the pill itself is ~31pt high.
                          hitSlop={{ top: 7, bottom: 7 }}
                          key={code}
                          style={[
                            styles.styleChip,
                            isDark ? styles.bgDarkChip : styles.bgLightChip,
                            { borderColor: currentTheme.border },
                            selectedStyle === s && {
                              backgroundColor: currentTheme.primaryFill,
                              borderColor: currentTheme.primaryFill,
                            },
                          ]}
                          onPress={() => {
                            editedStyleRef.current = true;
                            setSelectedStyle(s);
                            applyAutoMpm(s);
                          }}
                        >
                          <AppText
                            variant="caption"
                            style={[
                              styles.styleChipText,
                              { color: currentTheme.textSecondary },
                              selectedStyle === s && [
                                styles.textChipActive,
                                { color: currentTheme.onPrimary },
                              ],
                            ]}
                          >
                            {s}
                          </AppText>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                ))}

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Enregistrer les modifications"
                  accessibilityHint="Enregistre le titre, l'artiste, la danse et le MPM"
                  style={[
                    styles.button,
                    { backgroundColor: currentTheme.primaryFill },
                  ]}
                  onPress={() => {
                    handleSave().catch(() => {});
                  }}
                  testID="add-track-save-button"
                >
                  <AppText
                    variant="body"
                    style={[
                      styles.buttonText,
                      { color: currentTheme.onPrimary },
                    ]}
                  >
                    Enregistrer les modifications
                  </AppText>
                </TouchableOpacity>

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Supprimer la musique"
                  accessibilityHint="Retire la musique de la bibliothèque pour tout le monde, après confirmation"
                  style={[styles.button, styles.deleteButton]}
                  onPress={handleDelete}
                  testID="add-track-delete-button"
                >
                  <AppText
                    variant="body"
                    style={[styles.buttonText, styles.deleteButtonText]}
                  >
                    Supprimer la musique
                  </AppText>
                </TouchableOpacity>
              </ScrollView>
            )}
          </Animated.View>
        </DialogKeyboardView>
      </Animated.View>
    </AppModal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.25)",
    justifyContent: "center",
    padding: 20,
  },
  container: {
    width: "100%",
    borderRadius: 15,
    maxHeight: "80%",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 15,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "bold",
  },
  closeButton: {
    padding: 5,
  },
  closeText: {
    fontSize: 24,
    lineHeight: 24,
  },
  // flexShrink lets the ScrollView shrink to the space left under the header
  // inside the maxHeight card so its content scrolls (RN default flexShrink is
  // 0 → it would overflow and clip the bottom button).
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 28,
  },
  label: {
    marginBottom: 5,
    marginTop: 10,
  },
  groupLabel: {
    fontSize: 13,
    fontWeight: "600",
    marginTop: 10,
    marginBottom: 2,
    opacity: 0.8,
  },
  input: {
    fontFamily: "DMSans-Regular",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  button: {
    padding: 15,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 20,
  },
  deleteButton: {
    backgroundColor: "#D32F2F",
    marginTop: 12,
  },
  deleteButtonText: {
    color: "#FFF",
  },
  buttonText: {
    fontWeight: "bold",
    fontSize: 16,
  },
  loadingContent: {
    padding: 40,
    alignItems: "center",
  },
  loadingText: {
    marginTop: 10,
  },
  styleGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 5,
  },
  styleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 15,
    borderWidth: 1,
  },
  styleChipText: {
    fontSize: 13,
  },
  bgDarkInput: { backgroundColor: "#222" },
  bgLightInput: { backgroundColor: "#F5F5F5" },
  bgDarkChip: { backgroundColor: "#333" },
  bgLightChip: { backgroundColor: "#E0E0E0" },
  textChipActive: { fontWeight: "bold" },
});
