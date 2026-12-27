import { RotateCcw, X } from "lucide-react-native";
import React, { useEffect, useState } from "react";
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "./AppText";
import { radii } from "../constants/radii";
import { useTheme } from "../context/ThemeContext";

interface FilterSheetProps {
  visible: boolean;
  onClose: () => void;
  onReset: () => void;
  title?: string;
  /** Nombre de filtres actifs, affiché dans le libellé Réinitialiser. */
  activeCount?: number;
  children: React.ReactNode;
}

/**
 * Feuille de filtres (bottom-sheet) réutilisable. Les filtres s'appliquent en
 * direct (l'écran garde l'état) ; la feuille propose Réinitialiser + Fermer.
 */
export const FilterSheet = ({
  visible,
  onClose,
  onReset,
  title = "Filtres",
  activeCount = 0,
  children,
}: FilterSheetProps) => (
  <Modal
    visible={visible}
    transparent
    animationType="slide"
    onRequestClose={onClose}
  >
    {/* Insets of the modal's own window: on Android they can differ from those
        of the app behind it (navigation bar on the side in landscape). */}
    <SafeAreaProvider>
      <FilterSheetContent
        visible={visible}
        onClose={onClose}
        onReset={onReset}
        title={title}
        activeCount={activeCount}
      >
        {children}
      </FilterSheetContent>
    </SafeAreaProvider>
  </Modal>
);

const FilterSheetContent = ({
  visible,
  onClose,
  onReset,
  title,
  activeCount,
  children,
}: Required<FilterSheetProps>) => {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // Hauteur du clavier : la carte reste ancrée en bas (son fond court derrière
  // le clavier, pas de trou), et paddingBottom = hauteur du clavier remonte le
  // contenu (ex. champs MPM) au-dessus du clavier.
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    if (!visible) return undefined;
    const show = Keyboard.addListener("keyboardWillShow", (e) =>
      setKeyboardHeight(e.endCoordinates.height),
    );
    const hide = Keyboard.addListener("keyboardWillHide", () =>
      setKeyboardHeight(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, [visible]);

  return (
    <>
      {/* Fond et carte sont frères : un Pressable englobant la carte serait
          lu par VoiceOver comme un seul élément et masquerait les filtres. */}
      <View style={styles.root}>
        <Pressable
          style={[StyleSheet.absoluteFill, styles.backdrop]}
          onPress={onClose}
          testID="filter-sheet-backdrop"
          accessibilityRole="button"
          accessibilityLabel="Fermer les filtres"
          accessibilityHint="Ferme le panneau de filtres"
        />
        <View
          testID="filter-sheet-card"
          onAccessibilityEscape={onClose}
          style={[
            styles.card,
            {
              backgroundColor: theme.surface,
              paddingLeft: 20 + insets.left,
              paddingRight: 20 + insets.right,
              // Above the home indicator (never a hardcoded inset).
              paddingBottom:
                keyboardHeight > 0
                  ? keyboardHeight
                  : Math.max(28, insets.bottom + 16),
            },
          ]}
        >
          <View style={styles.header}>
            <AppText
              variant="h3"
              color={theme.text}
              style={styles.title}
              accessibilityRole="header"
            >
              {title}
            </AppText>
            <TouchableOpacity
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Fermer"
              accessibilityHint="Ferme le panneau de filtres"
              hitSlop={12}
            >
              <X size={22} color={theme.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.body}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>

          <TouchableOpacity
            onPress={onReset}
            disabled={activeCount === 0}
            accessibilityRole="button"
            accessibilityLabel={
              activeCount > 0
                ? `Réinitialiser les filtres, ${activeCount} actif${activeCount > 1 ? "s" : ""}`
                : "Réinitialiser les filtres"
            }
            accessibilityHint="Efface tous les filtres actifs"
            accessibilityState={{ disabled: activeCount === 0 }}
            testID="filter-reset"
            style={[
              styles.resetButton,
              {
                borderColor: theme.border,
                opacity: activeCount === 0 ? 0.4 : 1,
              },
            ]}
          >
            <RotateCcw size={18} color={theme.text} />
            <AppText variant="button" color={theme.text}>
              Réinitialiser{activeCount > 0 ? ` (${activeCount})` : ""}
            </AppText>
          </TouchableOpacity>
        </View>
      </View>
    </>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  card: {
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingTop: 16,
    // Marges latérales : dynamiques (barre de navigation), voir le JSX.
    // paddingBottom est dynamique (= hauteur du clavier) — voir le JSX.
    maxHeight: "92%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  title: { flex: 1 },
  body: { flexShrink: 1 },
  resetButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderRadius: radii.md,
    paddingVertical: 12,
    marginTop: 16,
  },
});
