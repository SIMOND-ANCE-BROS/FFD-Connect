import { formatDiscipline } from "@ffd-connect/shared";
import { CheckCircle2, Circle, TrendingUp } from "lucide-react-native";
import React from "react";
import { StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import type { AppTheme } from "../../../context/ThemeContext";
import type {
  CareerLevelCondition,
  CareerLevelProgress,
  CareerLevelTrack,
} from "../../../services/api/career-api";

interface LevelProgressSectionProps {
  theme: AppTheme;
  /** Null or undefined: older backend, or nothing loaded yet. */
  progress: CareerLevelProgress | null | undefined;
}

const plural = (count: number, word: string): string =>
  `${count} ${word}${count > 1 ? "s" : ""}`;

const TITLES: Record<CareerLevelCondition["kind"], string> = {
  EVENTS: "Épreuves classificatrices",
  CRITERIUM: "Critérium national",
  POINTS: "Points",
  PASSPORT: "Passeport Danse",
};

/**
 * The app only knows what was recorded in it: « nothing recorded » is never
 * worded as « not done ».
 */
function conditionText(
  { kind, current, target, required }: CareerLevelCondition,
  track: CareerLevelTrack,
): string {
  const left = target - current;
  switch (kind) {
    case "EVENTS":
      if (target === 1) {
        return left > 0
          ? "Aucune épreuve enregistrée cette saison. Il en faut une."
          : "Participation enregistrée cette saison.";
      }
      return left > 0
        ? `${current} sur ${target}. Encore ${plural(left, "épreuve")}.`
        : `${plural(current, "épreuve")} sur ${target} demandées.`;
    case "CRITERIUM":
      return left > 0
        ? "Rien d'enregistré dans l'app. Il en faut un à ce niveau."
        : "Participation enregistrée.";
    case "POINTS":
      return left > 0
        ? `${current} sur ${target}. Encore ${plural(left, "point")}.`
        : `${plural(current, "point")} sur ${target} demandés.`;
    case "PASSPORT": {
      const colour = (required ?? "").toLowerCase();
      return left > 0
        ? `Couleur ${colour} demandée en ${formatDiscipline(track.discipline)}, à vous et à votre partenaire.`
        : `Vous avez la couleur ${colour} demandée. Votre partenaire doit l'avoir aussi.`;
    }
  }
}

/** What is left before the next level (#6); hidden without data. */
export function LevelProgressSection({
  theme,
  progress,
}: LevelProgressSectionProps) {
  if (!progress || progress.tracks.length === 0) return null;
  return (
    <View style={styles.section} testID="level-progress-section">
      <View style={styles.titleRow}>
        <TrendingUp size={22} color={theme.primary} />
        <AppText
          variant="h2"
          accessibilityRole="header"
          style={[styles.flex, { color: theme.text }]}
        >
          Vers le niveau supérieur
        </AppText>
      </View>
      {progress.tracks.map((track) => (
        <View
          key={track.discipline}
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
          testID={`level-progress-${track.discipline}`}
        >
          <AppText variant="h3" style={{ color: theme.text }}>
            {formatDiscipline(track.discipline)} : {track.level} vers{" "}
            {track.nextLevel}
          </AppText>
          {track.conditions.map((condition) => (
            <Condition
              key={condition.kind}
              theme={theme}
              condition={condition}
              text={conditionText(condition, track)}
            />
          ))}
          <PointsNote theme={theme} track={track} />
        </View>
      ))}
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        Repères tirés du règlement technique {progress.rulesYear} (article 3),
        pour les couples, d&apos;après les résultats enregistrés dans
        l&apos;app. Les changements de niveau ont lieu le 1er septembre et seule
        la fédération les décide.
      </AppText>
    </View>
  );
}

function PointsNote({
  theme,
  track,
}: {
  theme: AppTheme;
  track: CareerLevelTrack;
}) {
  const notes: string[] = [];
  if (track.pointsSince) {
    const since = new Date(track.pointsSince).toLocaleDateString("fr-FR");
    notes.push(
      `Points comptés depuis le ${since}, début de votre couple dans l'app : ils repartent à zéro quand on change de partenaire.`,
    );
  }
  if (track.resultsWithoutPoints > 0) {
    notes.push(
      `${plural(track.resultsWithoutPoints, "résultat")} sans nombre de couples : points non comptés.`,
    );
  }
  if (notes.length === 0) return null;
  return (
    <AppText variant="caption" style={{ color: theme.textSecondary }}>
      {notes.join(" ")}
    </AppText>
  );
}

function Condition({
  theme,
  condition,
  text,
}: {
  theme: AppTheme;
  condition: CareerLevelCondition;
  text: string;
}) {
  const { kind, current, target } = condition;
  const met = current >= target;
  const Icon = met ? CheckCircle2 : Circle;
  const ratio = Math.min(current / target, 1);
  // One element for the screen reader: the icon and the gauge only repeat
  // what the text says.
  return (
    <View style={styles.condition} accessible testID={`level-${kind}`}>
      <Icon size={20} color={met ? theme.successText : theme.textSecondary} />
      <View style={styles.conditionBody}>
        <AppText variant="body" weight="600" style={{ color: theme.text }}>
          {TITLES[kind]}
        </AppText>
        {target > 1 && (
          <View style={[styles.gauge, { borderColor: theme.textSecondary }]}>
            <View
              testID={`level-gauge-${kind}`}
              style={[
                styles.gaugeFill,
                {
                  width: `${Math.round(ratio * 100)}%`,
                  backgroundColor: met ? theme.successText : theme.primary,
                },
              ]}
            />
          </View>
        )}
        <AppText variant="caption" style={{ color: theme.textSecondary }}>
          {text}
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 24, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex: { flex: 1 },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, gap: 12 },
  condition: { flexDirection: "row", gap: 10 },
  conditionBody: { flex: 1, gap: 4 },
  gauge: {
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    overflow: "hidden",
    marginVertical: 4,
  },
  gaugeFill: { height: "100%" },
});
