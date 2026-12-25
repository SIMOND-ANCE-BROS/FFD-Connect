import { formatDiscipline } from "@ffd-connect/shared";
import { CheckCircle2, Circle, Clock, Trophy } from "lucide-react-native";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import type { AppTheme } from "../../../context/ThemeContext";
import type {
  CareerSelection,
  CareerSelectionStep,
  CareerSelectionTrack,
} from "../../../services/api/career-api";

interface SelectionPathSectionProps {
  theme: AppTheme;
  /** Null or undefined: older backend, or nothing loaded yet. */
  selection: CareerSelection | null | undefined;
}

/**
 * The app only knows what was recorded in it: « nothing recorded » is never
 * worded as « not done ».
 */
function regionalText(track: CareerSelectionTrack): string {
  const rule = track.cups
    ? "Y participer est obligatoire pour pouvoir être sélectionné."
    : "Dans votre classe d'âge, y participer suffit pour être sélectionné.";
  switch (track.regional) {
    case "PLAYED":
      return `Participation enregistrée. ${rule}`;
    case "REGISTERED":
      return `Inscription confirmée. ${rule}`;
    case "NONE":
      return `Rien d'enregistré dans l'app cette saison. ${rule}`;
  }
}

function cupsText({
  counted,
  latest,
}: NonNullable<CareerSelectionTrack["cups"]>): string {
  const rule =
    counted === 1
      ? "Votre meilleur résultat compte pour le classement Top Danse."
      : `Vos ${counted} meilleurs résultats comptent pour le classement Top Danse.`;
  if (latest.length === 0) {
    return `Aucune Coupe de France passée dans l'app pour l'instant. ${rule}`;
  }
  const played = latest.filter((cup) => cup.step === "PLAYED").length;
  const among =
    latest.length === 1
      ? "sur la dernière"
      : `sur les ${latest.length} dernières`;
  return `${played} participation${played > 1 ? "s" : ""} enregistrée${played > 1 ? "s" : ""} ${among}. ${rule}`;
}

const cupsStep = (track: CareerSelectionTrack): CareerSelectionStep =>
  track.cups &&
  track.cups.latest.filter((cup) => cup.step === "PLAYED").length >=
    track.cups.counted
    ? "PLAYED"
    : "NONE";

/** The dancer's path to the French championship (#6); hidden without data. */
export function SelectionPathSection({
  theme,
  selection,
}: SelectionPathSectionProps) {
  if (!selection || selection.tracks.length === 0) return null;
  return (
    <View style={styles.section} testID="selection-path-section">
      <View style={styles.titleRow}>
        <Trophy size={22} color={theme.primary} />
        <AppText
          variant="h2"
          accessibilityRole="header"
          style={[styles.flex, { color: theme.text }]}
        >
          Vers le championnat de France
        </AppText>
      </View>
      {selection.tracks.map((track) => (
        <View
          key={`${track.discipline}-${track.ageGroup}`}
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
          testID={`selection-path-${track.discipline}-${track.ageGroup}`}
        >
          <AppText variant="h3" style={{ color: theme.text }}>
            {formatDiscipline(track.discipline)}, {track.ageGroup}
          </AppText>
          <Step
            theme={theme}
            step={track.regional}
            title={`Championnat régional ${selection.season}`}
            text={regionalText(track)}
          />
          {track.cups && (
            <Step
              theme={theme}
              step={cupsStep(track)}
              title="Coupes de France"
              text={cupsText(track.cups)}
            >
              <CupsGauge theme={theme} cups={track.cups.latest} />
            </Step>
          )}
        </View>
      ))}
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        Repères tirés du règlement sportif {selection.rulesYear} (articles 15 et
        16), pour les couples. La fédération fixe chaque année le nombre de
        couples retenus : seule sa liste fait foi.
      </AppText>
    </View>
  );
}

const STEP_ICONS = {
  PLAYED: CheckCircle2,
  REGISTERED: Clock,
  NONE: Circle,
} as const;

function Step({
  theme,
  step,
  title,
  text,
  children,
}: {
  theme: AppTheme;
  step: CareerSelectionStep;
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  const Icon = STEP_ICONS[step];
  // One element for the screen reader: the icon and the gauge only repeat
  // what the text says.
  return (
    <View style={styles.step} accessible>
      <Icon
        size={20}
        color={step === "PLAYED" ? theme.successText : theme.textSecondary}
      />
      <View style={styles.stepBody}>
        <AppText variant="body" weight="600" style={{ color: theme.text }}>
          {title}
        </AppText>
        {children}
        <AppText variant="caption" style={{ color: theme.textSecondary }}>
          {text}
        </AppText>
      </View>
    </View>
  );
}

/** One segment per cup, the oldest on the left. */
function CupsGauge({
  theme,
  cups,
}: {
  theme: AppTheme;
  cups: NonNullable<CareerSelectionTrack["cups"]>["latest"];
}) {
  if (cups.length === 0) return null;
  return (
    <View style={styles.gauge}>
      {[...cups].reverse().map((cup) => (
        <View
          key={cup.id}
          testID={`selection-cup-${cup.step}`}
          style={[
            styles.gaugeSegment,
            cup.step === "PLAYED"
              ? {
                  backgroundColor: theme.successText,
                  borderColor: theme.successText,
                }
              : { borderColor: theme.textSecondary },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 24, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex: { flex: 1 },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 12 },
  step: { flexDirection: "row", gap: 10 },
  stepBody: { flex: 1, gap: 4 },
  gauge: { flexDirection: "row", gap: 6, marginVertical: 4 },
  gaugeSegment: { flex: 1, height: 8, borderRadius: 4, borderWidth: 1 },
});
