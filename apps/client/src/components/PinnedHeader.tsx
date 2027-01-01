import MaskedView from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import React, { useState } from "react";
import { Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WRAP_FROM_SCALE, WrappingText } from "./WrappingText";
import { AppTheme } from "../context/ThemeContext";

/** Hauteur de la barre de titre (hors safe-area et hors contenu épinglé). */
export const PINNED_HEADER_BAR = 56;

/**
 * Le flou déborde de cette hauteur sous le contenu pour s'y estomper. Court
 * (12 px, contre 28 avant) : les listes commencent juste sous l'en-tête, sans
 * vide visible (retour bêta sur Compétitions et Bibliothèque).
 */
export const PINNED_HEADER_FADE = 12;
const FADE_TAIL = PINNED_HEADER_FADE;

/** From this width, a large title still fits between the buttons. */
const WIDE_WINDOW = 600;

interface PinnedHeaderProps {
  theme: AppTheme;
  isDark: boolean;
  title: string;
  left?: React.ReactNode;
  right?: React.ReactNode;
  /** Contenu épinglé sous le titre (recherche, filtres…) — toujours visible,
   *  sur le verre ; la liste défile dessous. */
  children?: React.ReactNode;
  /**
   * Remonte la hauteur SOUS LAQUELLE la liste peut commencer : le contenu mesuré
   * PLUS le fondu qui déborde dessous. C'est la hauteur visuelle de l'en-tête,
   * pas celle de sa boîte — les deux diffèrent de `FADE_TAIL`.
   */
  onHeightChange?: (height: number) => void;
}

/**
 * En-tête « verre » FIXE (#glass-header). Le titre + la recherche + les filtres
 * restent épinglés et flous ; la liste défile dessous. Le fond flou s'estompe en
 * bas via un masque dégradé (même fondu « smootherstep » que GlassHeader) → pas
 * de démarcation franche. Nécessite @react-native-masked-view (build natif).
 */
export const PinnedHeader = ({
  theme,
  isDark,
  title,
  left,
  right,
  children,
  onHeightChange,
}: PinnedHeaderProps) => {
  const insets = useSafeAreaInsets();
  const { fontScale, width } = useWindowDimensions();
  // Large text between a back button and actions: only the first word of the
  // title was left. It gets a line of its own.
  const titleBelow =
    fontScale >= WRAP_FROM_SCALE && !!left && !!right && width < WIDE_WINDOW;
  const [contentH, setContentH] = useState(insets.top + 120);

  const total = contentH + FADE_TAIL;
  const solidStop = Math.min(0.92, contentH / total);
  const span = 1 - solidStop;

  const titleText = (
    <WrappingText
      variant="h3"
      color={theme.text}
      maxLines={titleBelow ? 4 : 2}
      // Screen title: VoiceOver/TalkBack "headings" rotor lands here.
      accessibilityRole="header"
      style={titleBelow ? styles.titleBelow : styles.title}
    >
      {title}
    </WrappingText>
  );

  return (
    <View
      style={styles.container}
      pointerEvents="box-none"
      testID="pinned-header"
    >
      {/* Fond flou : déborde de FADE_TAIL sous le contenu et s'y estompe (masque
          smootherstep, pente nulle en sortie de plateau → aucun bord net). */}
      <View
        style={[StyleSheet.absoluteFill, { bottom: -FADE_TAIL }]}
        pointerEvents="none"
      >
        <MaskedView
          style={StyleSheet.absoluteFill}
          maskElement={
            <LinearGradient
              colors={[
                "rgba(0,0,0,1)",
                "rgba(0,0,0,1)",
                "rgba(0,0,0,0.9)",
                "rgba(0,0,0,0.5)",
                "rgba(0,0,0,0.1)",
                "rgba(0,0,0,0)",
              ]}
              locations={[
                0,
                solidStop,
                solidStop + 0.25 * span,
                solidStop + 0.5 * span,
                solidStop + 0.75 * span,
                1,
              ]}
              style={StyleSheet.absoluteFill}
            />
          }
        >
          {Platform.OS === "android" ? (
            // expo-blur does not blur on Android: the text scrolling behind
            // stayed readable through the title. Opaque surface instead.
            <View
              testID="pinned-header-surface"
              style={[
                StyleSheet.absoluteFill,
                { backgroundColor: theme.background },
              ]}
            />
          ) : (
            <>
              <BlurView
                testID="pinned-header-blur"
                intensity={isDark ? 35 : 50}
                tint={isDark ? "dark" : "light"}
                style={StyleSheet.absoluteFill}
              />
              <View
                style={[
                  StyleSheet.absoluteFill,
                  {
                    backgroundColor: isDark
                      ? "rgba(0,0,0,0.18)"
                      : "rgba(255,255,255,0.28)",
                  },
                ]}
              />
            </>
          )}
        </MaskedView>
      </View>

      {/* Contenu opaque au-dessus du flou (non masqué). */}
      <View
        style={{ paddingTop: insets.top }}
        testID="pinned-header-content"
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          setContentH(h);
          // `h` est la hauteur du contenu ; le flou, lui, déborde de FADE_TAIL
          // en dessous (`bottom: -FADE_TAIL` plus haut). Remonter `h` seul
          // faisait commencer les listes DANS le fondu, à 20 px sous leur
          // premier élément — le défaut visible sur les dix-huit écrans qui
          // s'en servent. C'est bien la hauteur visuelle qu'on publie.
          onHeightChange?.(h + FADE_TAIL);
        }}
      >
        <View style={[styles.bar, titleBelow && styles.barWrapped]}>
          {left ? <View style={styles.left}>{left}</View> : null}
          {titleBelow ? null : titleText}
          {right ? <View style={styles.right}>{right}</View> : null}
          {titleBelow ? titleText : null}
        </View>
        {children}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    zIndex: 100,
  },
  bar: {
    minHeight: PINNED_HEADER_BAR,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
  },
  left: {
    justifyContent: "center",
    marginRight: 4,
  },
  right: {
    flexDirection: "row",
    alignItems: "center",
    marginLeft: 8,
  },
  // Titre aligné à gauche : ne bouge jamais quel que soit le nombre d'icônes.
  // marginBottom:0 annule le marginBottom:8 hérité de la typo h3, qui décalait
  // le titre vers le haut par rapport au chevron de retour et aux icônes.
  title: {
    flex: 1,
    marginBottom: 0,
  },
  barWrapped: {
    flexWrap: "wrap",
    justifyContent: "space-between",
    paddingTop: 6,
  },
  titleBelow: {
    flexBasis: "100%",
    marginBottom: 0,
    paddingHorizontal: 4,
  },
});
