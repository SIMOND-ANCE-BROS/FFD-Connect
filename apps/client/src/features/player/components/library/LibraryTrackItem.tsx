import { ArrowDownCircle, Music } from "lucide-react-native";
import React from "react";
import {
  Alert,
  Animated,
  Image,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import { AppText } from "../../../../components/AppText";
import { WrappingText } from "../../../../components/WrappingText";
import { AppTheme } from "../../../../context/ThemeContext";
import { DEBUG_PLAYER } from "../../../../config";
import { useIsOnline } from "../../../../hooks/useIsOnline";
import { joinA11yLabel } from "../../../../utils/a11y";
import { logger } from "../../../../utils/logger";
import { TrackData } from "../../context/PlayerContext";
import { useTempoUnit } from "../../../../stores/danceCatalog.store";
import { storedPasoClashCount } from "../../utils/pasoClashes";
import { EQ_BAR_MAX_HEIGHT, libraryStyles as styles } from "./library.styles";

/** Equalizer bar height (px) → scaleY, so the native driver can animate it. */
const barScale = (height: Animated.Value) => ({
  transform: [
    {
      scaleY: height.interpolate({
        inputRange: [0, EQ_BAR_MAX_HEIGHT],
        outputRange: [0, 1],
      }),
    },
  ],
});

/**
 * Badge paso doble : nombre de clashs renseignés (« 2 clashs »), ou
 * « Clashs estimés » tant qu'aucun n'est saisi. `null` pour une autre danse.
 */
export function pasoClashLabel(
  style: string | undefined,
  clashTimecodes: number[] | undefined,
): string | null {
  const count = storedPasoClashCount(style, clashTimecodes);
  if (count === null) return null;
  if (count === 0) return "Clashs estimés";
  return `${count} clash${count > 1 ? "s" : ""}`;
}

interface LibraryTrackItemProps {
  item: TrackData;
  currentTheme: AppTheme;
  isDark: boolean;
  isCurrent: boolean;
  isPlaying: boolean;
  bar1: Animated.Value;
  bar2: Animated.Value;
  bar3: Animated.Value;
  onPress: (item: TrackData) => void;
  onLongPress?: (item: TrackData) => void;
  /**
   * Registers the row's host view (null on unmount), so the screen can give
   * the reader focus back to the row when its long-press sheet closes (#22).
   */
  registerRow?: (id: string, node: ViewInstance | null) => void;
}

export const LibraryTrackItem = React.memo(
  ({
    item,
    currentTheme,
    isDark,
    isCurrent,
    isPlaying,
    bar1,
    bar2,
    bar3,
    onPress,
    onLongPress,
    registerRow,
  }: LibraryTrackItemProps) => {
    const isOnline = useIsOnline();
    // Hors ligne, seules les copies locales (favoris téléchargés / imports)
    // sont jouables — les autres sont grisées (#416).
    const unavailableOffline = !isOnline && !item.isDownloaded;
    // Playing row, equalizer and « downloaded » icon. The secondary token is
    // ffdBlue in dark mode (~1.8:1 on the dark rows): the bright cyan there.
    const playingAccent = isDark
      ? currentTheme.primary
      : currentTheme.secondary;
    const tempoUnit = useTempoUnit(item.style);
    const tempo = item.baseBpm
      ? Math.round(item.baseBpm * tempoUnit.factor)
      : null;
    const clashLabel = pasoClashLabel(item.style, item.clashTimecodes);
    // One sentence instead of every badge read separately ("A", "MPM"…).
    const a11yLabel = joinA11yLabel([
      item.title,
      item.artist,
      item.style,
      clashLabel,
      tempo ? `${tempo} ${tempoUnit.label}` : null,
      item.isDownloaded ? "disponible hors ligne" : null,
      isCurrent ? (isPlaying ? "en cours de lecture" : "en pause") : null,
      unavailableOffline ? "indisponible hors ligne" : null,
    ]);

    const handlePress = () => {
      if (unavailableOffline) {
        Alert.alert(
          "Non disponible hors ligne",
          "Ajoutez ce titre aux favoris ❤️ pour qu'il soit téléchargé et écoutable sans connexion.",
        );
        return;
      }
      onPress(item);
    };

    return (
      <TouchableOpacity
        ref={registerRow ? (node) => registerRow(item.id, node) : undefined}
        accessibilityRole="button"
        accessibilityLabel={a11yLabel}
        accessibilityHint={
          onLongPress
            ? "Lance la lecture. Autres actions disponibles via le rotor ou un appui long"
            : "Lance la lecture"
        }
        // Long press (queue, favourites…) is also reachable from the
        // VoiceOver rotor / TalkBack actions menu.
        accessibilityActions={
          onLongPress
            ? [
                { name: "activate" },
                { name: "longpress", label: "Plus d'actions" },
              ]
            : undefined
        }
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "longpress") {
            onLongPress?.(item);
          } else {
            handlePress();
          }
        }}
        testID={`library-track-${item.id}`}
        style={[
          styles.trackItem,
          { backgroundColor: currentTheme.surface },
          isCurrent && [
            styles.currentTrackHighlight,
            {
              backgroundColor: isDark ? "rgba(0, 136, 206, 0.1)" : "#F0F9FF",
              borderLeftColor: playingAccent,
            },
          ],
          unavailableOffline && styles.trackItemUnavailable,
        ]}
        onPress={handlePress}
        onLongPress={onLongPress ? () => onLongPress(item) : undefined}
      >
        <View
          style={[
            styles.imageContainer,
            isDark ? styles.imageContainerDark : styles.imageContainerLight,
          ]}
        >
          {item.artwork ? (
            <Image
              source={{ uri: item.artwork }}
              style={styles.artwork}
              onError={
                DEBUG_PLAYER
                  ? (e) => {
                      logger.warn("[Library] Artwork load failed", {
                        uri: item.artwork?.slice(0, 60),
                        nativeEvent: e.nativeEvent,
                      });
                    }
                  : undefined
              }
            />
          ) : (
            <View style={styles.artworkPlaceholder}>
              {item.style ? (
                <AppText
                  variant="h2"
                  weight="bold"
                  color={currentTheme.textSecondary}
                  // Fixed 48pt tile; the style is written in full below.
                  maxFontSizeMultiplier={1.2}
                  style={styles.artworkLetter}
                >
                  {item.style.charAt(0)}
                </AppText>
              ) : (
                <Music size={24} color={currentTheme.textSecondary} />
              )}
            </View>
          )}
          {isCurrent && isPlaying && (
            <View style={styles.playingOverlay}>
              <View style={styles.playingIndicator}>
                <Animated.View
                  testID="library-eq-bar"
                  style={[
                    styles.playingBar,
                    { backgroundColor: playingAccent },
                    barScale(bar1),
                  ]}
                />
                <Animated.View
                  testID="library-eq-bar"
                  style={[
                    styles.playingBar,
                    { backgroundColor: playingAccent },
                    barScale(bar2),
                  ]}
                />
                <Animated.View
                  testID="library-eq-bar"
                  style={[
                    styles.playingBar,
                    { backgroundColor: playingAccent },
                    barScale(bar3),
                  ]}
                />
              </View>
            </View>
          )}
        </View>

        <View style={styles.trackInfo}>
          <WrappingText
            variant="body"
            maxLines={6}
            weight="600"
            color={isCurrent ? playingAccent : currentTheme.text}
            style={styles.trackTitle}
          >
            {item.title}
          </WrappingText>
          <WrappingText
            variant="caption"
            color={currentTheme.textSecondary}
            maxLines={3}
          >
            {item.artist}
          </WrappingText>
          {item.style && (
            <View style={styles.badgeRow}>
              <View
                style={[
                  styles.styleBadge,
                  isDark ? styles.styleBadgeDark : styles.styleBadgeLight,
                ]}
              >
                <AppText
                  variant="caption"
                  weight="600"
                  color={currentTheme.textSecondary}
                  style={styles.styleText}
                >
                  {item.style}
                </AppText>
              </View>
              {clashLabel && (
                <View
                  style={[
                    styles.styleBadge,
                    isDark ? styles.styleBadgeDark : styles.styleBadgeLight,
                  ]}
                  testID={`library-track-${item.id}-clashes`}
                  accessibilityLabel={clashLabel}
                  accessibilityHint="Nombre de clashs renseignés pour ce paso doble"
                >
                  <AppText
                    variant="caption"
                    weight="600"
                    color={currentTheme.textSecondary}
                    style={styles.styleText}
                  >
                    {clashLabel}
                  </AppText>
                </View>
              )}
            </View>
          )}
        </View>

        <View style={styles.rightActions}>
          {item.isDownloaded ? (
            <ArrowDownCircle
              size={16}
              color={playingAccent}
              testID={`library-track-${item.id}-downloaded`}
            />
          ) : null}
          <View
            style={[
              styles.bpmBadge,
              isDark ? styles.bpmBadgeDark : styles.bpmBadgeLight,
            ]}
          >
            <AppText variant="body" weight="bold" color={currentTheme.text}>
              {tempo ?? "-"}
            </AppText>
            <AppText
              variant="caption"
              color={currentTheme.textSecondary}
              style={styles.bpmLabel}
            >
              {tempoUnit.label}
            </AppText>
          </View>
        </View>
      </TouchableOpacity>
    );
  },
);
