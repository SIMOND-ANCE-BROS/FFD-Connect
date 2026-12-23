import { Check } from "lucide-react-native";
import React from "react";
import { Alert, Text, TouchableOpacity, View } from "react-native";
import type { AppTheme } from "../../../context/ThemeContext";
import { ClubDisciplinesApiError } from "../../../services/api/club-disciplines-api";
import { createLogger } from "../../../utils/logger";
import { useClubDisciplines } from "../hooks/useClubDisciplines";
import { styles } from "./settings.styles";

const logger = createLogger("SettingsClubDisciplinesSection");

/**
 * Disciplines offered by the club (ADR-0026, #1025). Each tap is saved, like
 * the registration policy above it. Hidden while the lists are unknown
 * (offline, backend older than #1025).
 */
export const SettingsClubDisciplinesSection: React.FC<{ theme: AppTheme }> = ({
  theme,
}) => {
  const { disciplines, domains, saving, save } = useClubDisciplines();
  const choices = domains.filter((domain) => domain.disciplines.length > 0);
  if (!disciplines || choices.length === 0) return null;
  const selected = disciplines.map((d) => d.code);

  const toggle = async (code: string) => {
    const next = selected.includes(code)
      ? selected.filter((c) => c !== code)
      : [...selected, code];
    if (next.length === 0) {
      Alert.alert(
        "Disciplines du club",
        "Gardez au moins une discipline cochée.",
      );
      return;
    }
    try {
      await save(next);
    } catch (e) {
      logger.error("[Settings] set club disciplines failed", e);
      Alert.alert(
        "Erreur",
        e instanceof ClubDisciplinesApiError
          ? e.message
          : "Impossible d'enregistrer les disciplines du club.",
      );
    }
  };

  return (
    <>
      <View style={styles.sectionTitleContainer}>
        <Text
          accessibilityRole="header"
          style={[styles.sectionTitle, { color: theme.textSecondary }]}
        >
          Disciplines du club
        </Text>
      </View>
      {choices.map((domain) => (
        <View
          key={domain.code}
          style={[styles.card, { backgroundColor: theme.surface }]}
        >
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: theme.text }]}>
              {domain.label}
            </Text>
          </View>
          <View style={[styles.policyContainer, styles.gap12]}>
            {domain.disciplines.map((discipline) => {
              const checked = selected.includes(discipline.code);
              return (
                <TouchableOpacity
                  key={discipline.code}
                  testID={`settings-club-discipline-${discipline.code}`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked, disabled: saving }}
                  accessibilityLabel={discipline.label}
                  accessibilityHint="Indique si le club propose cette discipline"
                  disabled={saving}
                  onPress={() => {
                    toggle(discipline.code).catch(() => {});
                  }}
                  style={[
                    styles.policyOption,
                    checked
                      ? {
                          borderColor: theme.primary,
                          backgroundColor: `${theme.primary}10`,
                        }
                      : { borderColor: theme.border },
                  ]}
                >
                  <View
                    style={[
                      styles.checkbox,
                      {
                        borderColor: checked
                          ? theme.primary
                          : theme.textSecondary,
                      },
                    ]}
                  >
                    {checked && <Check size={14} color={theme.primary} />}
                  </View>
                  <Text
                    style={[
                      styles.policyLabel,
                      styles.flex1,
                      { color: theme.text },
                    ]}
                  >
                    {discipline.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ))}
    </>
  );
};
