import { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  ChevronDown,
  Flag,
  ListMusic,
  SlidersHorizontal,
} from "lucide-react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StatusBar,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
// Not React Native's own SafeAreaView, which does nothing on Android.
import { SafeAreaView } from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useShortLandscape } from "../../../hooks/useShortLandscape";
import { announce } from "../../../utils/announce";
import { RootStackParamList } from "../../../navigation/types";
import { audioPlayerStyles as styles } from "../components/audio-player.styles";
import {
  PasoClashEditorModal,
  type PasoClashEditorMode,
} from "../components/PasoClashEditorModal";
import { PlayerArtwork } from "../components/PlayerArtwork";
import { PlayerBpmControls } from "../components/PlayerBpmControls";
import { PlayerControls } from "../components/PlayerControls";
import { PlayerProgress } from "../components/PlayerProgress";
import { PlayerQueueModal } from "../components/PlayerQueueModal";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { PlayerTrackInfo } from "../components/PlayerTrackInfo";
import { useAudioPlayerLogic } from "../hooks/useAudioPlayerLogic";
import { isPasoDoble } from "../utils/pasoClashes";
import { useTempoUnit } from "../../../stores/danceCatalog.store";
import { usePlayerStore } from "../../../stores/player.store";
import { useAuthStore } from "../../../stores/auth.store";
import {
  TrackCorrectionModal,
  type CorrectableTrack,
} from "../../track-corrections/components/TrackCorrectionModal";

type AudioPlayerScreenProps = NativeStackScreenProps<
  RootStackParamList,
  "AudioPlayer"
>;

export const AudioPlayerScreen = ({ navigation }: AudioPlayerScreenProps) => {
  const { theme: currentTheme, isDark } = useTheme();
  const { state, actions } = useAudioPlayerLogic();
  const isLandscape = useShortLandscape();
  const { role, isGuest } = useAuthStore();
  const setCurrentTrack = usePlayerStore((s) => s.setCurrentTrack);
  // Éditeur de clashs : `null` = fermé, sinon le mode dans lequel il s'ouvre.
  const [clashEditorMode, setClashEditorMode] =
    useState<PasoClashEditorMode | null>(null);
  const [correctionVisible, setCorrectionVisible] = useState(false);
  // Screen-reader focus returns to the button that opened the modal.
  const queueButtonRef = useRef<ViewInstance>(null);
  const correctionButtonRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(correctionVisible, correctionButtonRef);
  useRestoreFocusOnClose(state.isQueueVisible, queueButtonRef);
  const isAdmin = useAuthStore((s) => s.hasRole("ADMIN"));
  // Tout compte connecté peut proposer une correction ; pas un invité.
  const canPropose = role !== null && role !== "GUEST" && !isGuest;
  const isPaso = isPasoDoble(state.currentTrack.style);
  const canEditClashes = isAdmin && isPaso;
  const canProposeClashes = canPropose && !isAdmin && isPaso;

  const { id, title, artist, style, baseBpm } = state.currentTrack;
  const tempoUnit = useTempoUnit(style);
  const correctionTrack = useMemo<CorrectableTrack>(
    () => ({ id, title, artist, style, bpm: baseBpm }),
    [id, title, artist, style, baseBpm],
  );

  // A playback error replaces the whole screen: say it out loud (VoiceOver
  // does not move focus to new content on its own).
  useEffect(() => {
    if (state.errorMessage)
      announce(`Erreur de lecture : ${state.errorMessage}`);
  }, [state.errorMessage]);

  if (!state.isPlayerReady || state.isLoading) {
    return (
      <View
        style={[
          styles.container,
          styles.centered,
          styles.backgroundFill,
          { backgroundColor: currentTheme.background },
        ]}
      >
        <ActivityIndicator
          size="large"
          color={currentTheme.primary}
          testID="audio-player-loading-indicator"
        />
        <AppText
          style={styles.loadingText}
          accessibilityLabel="Chargement du lecteur audio"
          accessibilityHint="Patientez pendant le chargement"
        >
          Chargement du lecteur...
        </AppText>
      </View>
    );
  }

  if (state.errorMessage) {
    return (
      <View
        style={[
          styles.container,
          styles.centered,
          styles.padding20,
          { backgroundColor: currentTheme.background },
        ]}
      >
        <AppText
          variant="h3"
          color={currentTheme.dangerText}
          style={styles.errorTitle}
          align="center"
        >
          Erreur
        </AppText>
        <AppText
          align="center"
          style={styles.marginBottom20}
          accessibilityRole="alert"
        >
          {state.errorMessage}
        </AppText>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Réessayer"
          accessibilityHint="Relance la lecture du morceau"
          testID="audio-player-retry-button"
          onPress={actions.togglePlayback}
          style={[
            styles.retryButton,
            styles.surfaceBackground,
            { backgroundColor: currentTheme.surface },
          ]}
        >
          <AppText color={currentTheme.primary} weight="bold">
            Réessayer
          </AppText>
        </TouchableOpacity>
      </View>
    );
  }

  const artwork = (
    <PlayerArtwork
      currentTheme={currentTheme}
      isDark={isDark}
      artwork={state.currentTrack.artwork}
      isBpmVisible={state.isBpmVisible && !isLandscape}
    />
  );

  const controls = (
    <>
      <PlayerTrackInfo
        currentTheme={currentTheme}
        isDark={isDark}
        currentTrack={state.currentTrack}
        isLiked={state.isLiked}
        isBpmVisible={state.isBpmVisible}
        toggleLike={actions.toggleLike}
        setIsBpmVisible={actions.setIsBpmVisible}
      />

      {state.isBpmVisible && (
        <PlayerBpmControls
          currentTheme={currentTheme}
          isDark={isDark}
          bpm={state.bpm}
          bpmDiff={state.bpmDiff}
          minMpm={state.minMpm}
          maxMpm={state.maxMpm}
          changeBpm={actions.changeBpm}
          resetBpm={actions.resetBpm}
          locked={state.isTempoLocked}
          onToggleLock={actions.toggleTempoLock}
          unit={tempoUnit}
        />
      )}

      <PlayerProgress
        currentTheme={currentTheme}
        isDark={isDark}
        progress={state.progress}
        seekTo={actions.seekTo}
        style={state.currentTrack.style}
        clashTimecodes={state.currentTrack.clashTimecodes}
        mpm={state.currentTrack.baseBpm}
      />

      <View style={styles.playerActionsRow}>
        {canEditClashes && (
          <TouchableOpacity
            onPress={() => setClashEditorMode("edit")}
            accessibilityRole="button"
            accessibilityLabel="Éditer les appels du paso doble"
            accessibilityHint="Ouvre l'éditeur des timecodes des appels (admin)"
            testID="paso-edit-clashes-button"
            style={styles.clashEditButton}
          >
            <SlidersHorizontal size={16} color={currentTheme.textSecondary} />
            <AppText variant="caption" color={currentTheme.textSecondary}>
              Éditer les appels
            </AppText>
          </TouchableOpacity>
        )}
        {canProposeClashes && (
          <TouchableOpacity
            onPress={() => setClashEditorMode("propose")}
            accessibilityRole="button"
            accessibilityLabel="Proposer les clashs du paso doble"
            accessibilityHint="Ouvre l'éditeur pour placer les clashs et les proposer aux administrateurs"
            testID="paso-propose-clashes-button"
            style={styles.clashEditButton}
          >
            <SlidersHorizontal size={16} color={currentTheme.textSecondary} />
            <AppText variant="caption" color={currentTheme.textSecondary}>
              Proposer les clashs
            </AppText>
          </TouchableOpacity>
        )}
        {canPropose && (
          <TouchableOpacity
            onPress={() => setCorrectionVisible(true)}
            ref={correctionButtonRef}
            accessibilityRole="button"
            accessibilityLabel="Signaler ou proposer une correction"
            accessibilityHint="Propose aux administrateurs une correction du titre, de l'artiste, de la danse ou du MPM"
            testID="player-propose-correction-button"
            style={styles.clashEditButton}
          >
            <Flag size={16} color={currentTheme.textSecondary} />
            <AppText variant="caption" color={currentTheme.textSecondary}>
              Signaler / proposer une correction
            </AppText>
          </TouchableOpacity>
        )}
      </View>

      <PlayerControls
        currentTheme={currentTheme}
        isShuffle={state.isShuffle}
        isPlaying={state.isPlaying}
        repeatMode={state.repeatMode}
        toggleShuffle={actions.toggleShuffle}
        handlePrev={actions.handlePrev}
        handleNext={actions.handleNext}
        togglePlayback={actions.togglePlayback}
        toggleRepeat={actions.toggleRepeat}
      />
    </>
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: currentTheme.background }]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Réduire le lecteur"
          accessibilityHint="Revient à l'écran précédent, la musique continue"
          testID="audio-player-back-button"
          onPress={() => navigation.goBack()}
          style={styles.headerButton}
        >
          <ChevronDown color={currentTheme.text} size={32} />
        </TouchableOpacity>

        <View style={styles.playlistNameContainer}>
          <AppText
            variant="caption"
            weight="600"
            style={styles.playlistLabel}
            color={currentTheme.text}
          >
            {state.currentTrack.playlist ?? "Titres likés"}
          </AppText>
        </View>

        <TouchableOpacity
          testID="audio-player-queue-button"
          ref={queueButtonRef}
          accessibilityRole="button"
          accessibilityLabel="Ouvrir la file d'attente"
          accessibilityHint="Affiche la liste des morceaux à suivre"
          style={styles.headerButton}
          onPress={actions.openQueue}
        >
          <ListMusic color={currentTheme.text} size={24} />
        </TouchableOpacity>
      </View>

      {/* On its side, a phone has no height for the artwork above the
          controls: they sit side by side, and the controls scroll. */}
      {isLandscape ? (
        <View style={styles.contentLandscape}>
          <View style={styles.artworkLandscape}>{artwork}</View>
          <ScrollView
            style={styles.backgroundFill}
            contentContainerStyle={styles.controlsLandscape}
            testID="audio-player-landscape-controls"
          >
            {controls}
          </ScrollView>
        </View>
      ) : (
        <View style={styles.content}>
          {artwork}
          {controls}
        </View>
      )}

      <PlayerQueueModal
        currentTheme={currentTheme}
        isDark={isDark}
        isQueueVisible={state.isQueueVisible}
        tracks={state.tracks}
        currentTrackId={state.currentTrack.id}
        closeQueue={actions.closeQueue}
        playQueueTrack={actions.playQueueTrack}
        removeQueueTrack={actions.removeQueueTrack}
        moveQueueTrack={actions.moveQueueTrack}
      />

      {/* Monté seulement à l'ouverture : les appels de départ sont calculés à
          partir de la durée connue à ce moment-là. */}
      {clashEditorMode !== null && (canEditClashes || canProposeClashes) && (
        <PasoClashEditorModal
          visible
          mode={clashEditorMode}
          trackId={state.currentTrack.id}
          style={state.currentTrack.style}
          clashTimecodes={state.currentTrack.clashTimecodes}
          mpm={state.currentTrack.baseBpm}
          position={state.progress.position}
          duration={state.progress.duration}
          isPlaying={state.isPlaying}
          onTogglePlay={actions.togglePlayback}
          onSeek={(s) => {
            actions.seekTo(s).catch(() => {});
          }}
          onClose={() => setClashEditorMode(null)}
          onSaved={(clashes) => {
            // Rafraîchit les marqueurs du lecteur sans recharger.
            setCurrentTrack({ ...state.currentTrack, clashTimecodes: clashes });
          }}
        />
      )}

      {correctionVisible && (
        <TrackCorrectionModal
          visible
          onClose={() => setCorrectionVisible(false)}
          track={correctionTrack}
        />
      )}
    </SafeAreaView>
  );
};
