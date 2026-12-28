import { BlurView } from "expo-blur";
import React, { useEffect, useRef, useState } from "react";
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
import { announce } from "../../../utils/announce";
import type {
  CreateTrackCorrectionDto,
  TrackCorrectionReason,
} from "../../../services/api/track-correction-api";
import { useCreateTrackCorrection } from "../hooks/useTrackCorrections";
import { ChoiceChip, chipStyles, DanceChips } from "./CorrectionChips";
import {
  CORRECTION_REASONS,
  MESSAGE_MAX_LENGTH,
  MPM_MAX,
  MPM_MIN,
  canonicalDance,
  parseMpm,
  sameDance,
} from "../utils/trackCorrections";

/** Valeurs actuelles de la piste, pour pré-remplir le formulaire. */
export interface CorrectableTrack {
  id: string;
  title: string;
  artist?: string;
  style?: string | null;
  /** MPM actuel. */
  bpm?: number;
}

interface TrackCorrectionModalProps {
  visible: boolean;
  onClose: () => void;
  /** Piste concernée. `null` tant qu'aucune piste n'est sélectionnée. */
  track: CorrectableTrack | null;
  /** Motif présélectionné à l'ouverture. */
  initialReason?: TrackCorrectionReason;
}

export const DELETE_REASON_REQUIRED =
  "Indiquez pourquoi retirer cette musique (doublon, mauvais fichier…).";

/** Libellé du champ commentaire : obligatoire pour « Autre » et la suppression. */
function messageLabel(reason: TrackCorrectionReason | null): string {
  if (reason === "OTHER") return "Décrivez le problème";
  if (reason === "DELETE")
    return "Pourquoi retirer cette musique ? (obligatoire)";
  return "Commentaire (facultatif)";
}

export const CORRECTION_SENT_TITLE = "Merci !";
export const CORRECTION_SENT_MESSAGE =
  "Proposition envoyée aux administrateurs.";

/**
 * Proposition de correction d'une piste (titre, artiste, danse, MPM, autre).
 * Les clashs paso doble ont leur parcours dédié dans le lecteur (« Proposer
 * les clashs »), absent de ce formulaire. Ouvert à tout utilisateur connecté : les champs sont
 * pré-remplis avec les valeurs actuelles, l'utilisateur corrige et peut
 * ajouter un commentaire. Un administrateur valide ou refuse ensuite.
 */
export const TrackCorrectionModal = ({
  visible,
  onClose,
  track,
  initialReason,
}: TrackCorrectionModalProps) => {
  const { theme: currentTheme, isDark } = useTheme();
  const createCorrection = useCreateTrackCorrection();

  const [reason, setReason] = useState<TrackCorrectionReason | null>(null);
  const [title, setTitle] = useState("");
  const [artist, setArtist] = useState("");
  const [style, setStyle] = useState<string | null>(null);
  const [mpm, setMpm] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const overlayOpacity = useRef(new Animated.Value(0)).current;
  const cardTranslateY = useRef(new Animated.Value(20)).current;

  useEffect(() => {
    if (!visible) {
      overlayOpacity.setValue(0);
      cardTranslateY.setValue(20);
      return;
    }
    // Réinitialise le formulaire à chaque ouverture, pré-rempli avec la piste.
    setReason(initialReason ?? null);
    setTitle(track?.title ?? "");
    setArtist(track?.artist ?? "");
    setStyle(canonicalDance(track?.style));
    setMpm(track?.bpm ? String(Math.round(track.bpm)) : "");
    setMessage("");
    setSending(false);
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
    ]).start();
  }, [visible, track, initialReason, overlayOpacity, cardTranslateY]);

  /** Corps de la requête, ou un message d'erreur de saisie. */
  const buildBody = (): CreateTrackCorrectionDto | string => {
    if (!track || !reason) return "Choisissez ce qui est incorrect.";
    const body: CreateTrackCorrectionDto = { trackId: track.id, reason };
    const trimmedMessage = message.trim();
    if (trimmedMessage) body.message = trimmedMessage;

    if (reason === "DELETE") {
      // Aucune valeur : seul le motif, obligatoire, accompagne la demande.
      return trimmedMessage ? body : DELETE_REASON_REQUIRED;
    }
    if (reason === "TITLE") {
      const t = title.trim();
      if (t && t !== track.title) body.title = t;
    } else if (reason === "ARTIST") {
      const a = artist.trim();
      if (a && a !== (track.artist ?? "")) body.artist = a;
    } else if (reason === "DANCE") {
      // Comparaison insensible à la casse, comme le backend.
      if (style && !sameDance(style, track.style)) body.style = style;
    } else if (reason === "MPM" && mpm.trim()) {
      const value = parseMpm(mpm);
      if (value === null) {
        return `Le MPM doit être un nombre entier entre ${MPM_MIN} et ${MPM_MAX}.`;
      }
      if (track.bpm === undefined || value !== Math.round(track.bpm)) {
        body.bpm = value;
      }
    }

    const hasValue =
      body.title !== undefined ||
      body.artist !== undefined ||
      body.style !== undefined ||
      body.bpm !== undefined;
    if (!hasValue && !body.message) {
      return "Modifiez la valeur proposée ou ajoutez un commentaire.";
    }
    return body;
  };

  const handleSubmit = async () => {
    const body = buildBody();
    if (typeof body === "string") {
      Alert.alert("Proposition incomplète", body);
      return;
    }
    setSending(true);
    // The form is replaced by a spinner: tell the reader what happens.
    announce("Envoi de la proposition");
    try {
      await createCorrection.mutateAsync(body);
      Alert.alert(CORRECTION_SENT_TITLE, CORRECTION_SENT_MESSAGE);
      onClose();
    } catch (error: unknown) {
      const msg =
        error instanceof Error ? error.message : "Une erreur est survenue";
      Alert.alert("Envoi impossible", msg);
      setSending(false);
    }
  };

  const inputStyle = [
    styles.input,
    isDark ? styles.bgDarkInput : styles.bgLightInput,
    { color: currentTheme.text, borderColor: currentTheme.border },
  ];

  const renderField = () => {
    switch (reason) {
      case "TITLE":
        return (
          <>
            <AppText
              variant="caption"
              style={[styles.label, { color: currentTheme.textSecondary }]}
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              Titre correct
            </AppText>
            <TextInput
              accessibilityLabel="Titre correct"
              accessibilityHint="Saisissez le bon titre de la musique"
              testID="correction-title-input"
              style={inputStyle}
              value={title}
              onChangeText={setTitle}
              maxLength={255}
            />
          </>
        );
      case "ARTIST":
        return (
          <>
            <AppText
              variant="caption"
              style={[styles.label, { color: currentTheme.textSecondary }]}
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              Artiste correct
            </AppText>
            <TextInput
              accessibilityLabel="Artiste correct"
              accessibilityHint="Saisissez le bon nom d'artiste"
              testID="correction-artist-input"
              style={inputStyle}
              value={artist}
              onChangeText={setArtist}
              maxLength={255}
            />
          </>
        );
      case "DANCE":
        return (
          <>
            <AppText
              variant="caption"
              style={[styles.label, { color: currentTheme.textSecondary }]}
              accessibilityRole="header"
            >
              Bonne danse
            </AppText>
            <DanceChips
              value={style}
              onChange={setStyle}
              testIDPrefix="correction-dance"
            />
          </>
        );
      case "MPM":
        return (
          <>
            <AppText
              variant="caption"
              style={[styles.label, { color: currentTheme.textSecondary }]}
              accessibilityElementsHidden
              importantForAccessibility="no"
            >
              MPM correct (mesures par minute)
            </AppText>
            <TextInput
              accessibilityLabel="MPM correct"
              accessibilityHint={
                track?.bpm
                  ? `Saisissez le bon tempo en mesures par minute. Valeur actuelle : ${Math.round(track.bpm)}`
                  : "Saisissez le bon tempo en mesures par minute"
              }
              testID="correction-mpm-input"
              style={inputStyle}
              value={mpm}
              onChangeText={setMpm}
              keyboardType="number-pad"
              maxLength={3}
            />
            {track?.bpm ? (
              <AppText
                variant="caption"
                style={[styles.hint, { color: currentTheme.textSecondary }]}
              >
                Valeur actuelle : {Math.round(track.bpm)} MPM
              </AppText>
            ) : null}
          </>
        );
      case "DELETE":
        return (
          <View
            style={[styles.infoBox, { borderColor: currentTheme.border }]}
            testID="correction-delete-info"
          >
            <AppText
              variant="caption"
              style={[styles.infoText, { color: currentTheme.text }]}
            >
              Un administrateur vérifiera la demande. Si elle est acceptée, la
              musique sera retirée de la bibliothèque pour tout le monde.
              Indiquez pourquoi ci-dessous (doublon, mauvais fichier…).
            </AppText>
          </View>
        );
      default:
        return null;
    }
  };

  const canSubmit = reason !== null;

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
          accessibilityLabel="Fermer la proposition"
          accessibilityHint="Ferme la fenêtre sans envoyer"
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
              { transform: [{ translateY: cardTranslateY }] },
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
                Proposer une correction
              </AppText>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Fermer"
                accessibilityHint="Ferme la fenêtre de proposition"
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

            {sending ? (
              <View style={styles.loadingContent}>
                <ActivityIndicator size="large" color={currentTheme.primary} />
                <AppText
                  variant="body"
                  style={[styles.loadingText, { color: currentTheme.text }]}
                >
                  Envoi...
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
                {track ? (
                  <>
                    <AppText
                      variant="body"
                      style={[styles.trackTitle, { color: currentTheme.text }]}
                      numberOfLines={2}
                    >
                      {track.title}
                    </AppText>
                    {track.artist ? (
                      <AppText
                        variant="caption"
                        style={[
                          styles.trackArtist,
                          { color: currentTheme.textSecondary },
                        ]}
                        numberOfLines={1}
                      >
                        {track.artist}
                      </AppText>
                    ) : null}
                  </>
                ) : null}

                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityRole="header"
                >
                  Qu&apos;est-ce qui est incorrect ?
                </AppText>
                <View style={chipStyles.grid}>
                  {CORRECTION_REASONS.map((r) => (
                    <ChoiceChip
                      key={r.value}
                      label={r.label}
                      selected={reason === r.value}
                      onPress={() => setReason(r.value)}
                      testID={`correction-reason-${r.value}`}
                      accessibilityHint="Sélectionne ce qui est incorrect"
                    />
                  ))}
                </View>

                {renderField()}

                <AppText
                  variant="caption"
                  style={[styles.label, { color: currentTheme.textSecondary }]}
                  accessibilityElementsHidden
                  importantForAccessibility="no"
                >
                  {messageLabel(reason)}
                </AppText>
                <TextInput
                  accessibilityLabel="Commentaire pour les administrateurs"
                  accessibilityHint={
                    reason === "DELETE" || reason === "OTHER"
                      ? `Obligatoire. ${messageLabel(reason).replace(" (obligatoire)", "")}`
                      : "Facultatif. Ajoutez des précisions pour les administrateurs"
                  }
                  style={[...inputStyle, styles.multiline]}
                  testID="correction-message-input"
                  value={message}
                  onChangeText={setMessage}
                  multiline
                  maxLength={MESSAGE_MAX_LENGTH}
                  placeholder={
                    reason === "DELETE"
                      ? "Ex. doublon de « … », mauvais fichier, son coupé…"
                      : "Ex. source, version de la musique…"
                  }
                  placeholderTextColor={currentTheme.textSecondary}
                />

                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel="Envoyer la proposition"
                  accessibilityHint="Envoie la proposition aux administrateurs pour validation"
                  accessibilityState={{ disabled: !canSubmit }}
                  disabled={!canSubmit}
                  style={[
                    styles.button,
                    {
                      backgroundColor: canSubmit
                        ? currentTheme.primaryFill
                        : currentTheme.disabledFill,
                    },
                  ]}
                  onPress={() => {
                    handleSubmit().catch(() => {});
                  }}
                  testID="correction-submit-button"
                >
                  <AppText
                    variant="body"
                    style={[
                      styles.buttonText,
                      {
                        color: canSubmit
                          ? currentTheme.onPrimary
                          : currentTheme.onDisabled,
                      },
                    ]}
                  >
                    Envoyer la proposition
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
    maxHeight: "85%",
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
  // flexShrink : le ScrollView rétrécit sous l'en-tête dans la carte bornée
  // par maxHeight, sinon il déborde et masque le bouton du bas.
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 28,
  },
  trackTitle: {
    fontSize: 16,
    fontWeight: "600",
  },
  trackArtist: {
    fontSize: 14,
    marginTop: 2,
    marginBottom: 6,
  },
  label: {
    marginBottom: 5,
    marginTop: 14,
  },
  hint: {
    fontSize: 13,
    marginTop: 4,
  },
  input: {
    fontFamily: "DMSans-Regular",
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  multiline: {
    minHeight: 80,
    textAlignVertical: "top",
  },
  infoBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
  },
  infoText: {
    fontSize: 14,
    lineHeight: 20,
  },
  button: {
    padding: 15,
    borderRadius: 8,
    alignItems: "center",
    marginTop: 24,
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
  bgDarkInput: { backgroundColor: "#222" },
  bgLightInput: { backgroundColor: "#F5F5F5" },
});
