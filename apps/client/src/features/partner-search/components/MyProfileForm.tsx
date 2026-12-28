import React, { useState } from "react";
import { StyleSheet, Switch, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { FormField } from "../../../components/FormField";
import { useTheme } from "../../../context/ThemeContext";
import type { PartnerSearchOwnProfileDto } from "../../../services/api/partner-search-api";
import { announce } from "../../../utils/announce";
import { useMyPartnerProfileActions } from "../hooks/usePartnerSearch";
import {
  ABOUT_MAX,
  GOAL_LABELS,
  REGIONS,
  ROLE_LABELS,
  STYLE_LABELS,
} from "../utils/partnerSearchCopy";
import { toBody, toForm, type ProfileForm } from "../utils/profileForm";
import { ChipChoice, optionsOf } from "./ChipChoice";

const REGION_OPTIONS = REGIONS.map((value) => ({ value, label: value }));

const RULES =
  "En enregistrant, vous acceptez d'être montré aux licenciés adultes qui cherchent aussi un partenaire, et de rester respectueux : propos ou photos déplacés, harcèlement et faux profils entraînent la suspension de l'accès.";

/** My answers; mount it once they are loaded. */
export function MyProfileForm({
  profile,
}: {
  profile: PartnerSearchOwnProfileDto | null;
}) {
  const { theme } = useTheme();
  const { save } = useMyPartnerProfileActions();
  const [form, setForm] = useState(() => toForm(profile));
  const [message, setMessage] = useState<{
    text: string;
    failed: boolean;
  } | null>(null);

  const change = (patch: Partial<ProfileForm>) => {
    setForm((current) => ({ ...current, ...patch }));
    setMessage(null);
  };
  const say = (text: string, failed: boolean) => {
    setMessage({ text, failed });
    announce(text);
  };

  const submit = () => {
    const result = toBody(form);
    if ("problem" in result) {
      say(result.problem, true);
      return;
    }
    save
      .mutateAsync(result.body)
      .then(() =>
        say(
          profile
            ? "Profil enregistré."
            : "Profil enregistré. Ajoutez maintenant vos photos, en haut de cette page.",
          false,
        ),
      )
      .catch((e: Error) => say(e.message, true));
  };

  return (
    <View>
      <ChipChoice
        title="Je danse"
        options={optionsOf(STYLE_LABELS)}
        isSelected={(style) => form.styles.includes(style)}
        onPress={(style) =>
          change({
            styles: form.styles.includes(style)
              ? form.styles.filter((s) => s !== style)
              : [...form.styles, style],
          })
        }
        hint="Ajoute ou retire cette danse"
        testID="partner-form-style"
      />
      <ChipChoice
        title="Mon rôle"
        options={optionsOf(ROLE_LABELS)}
        isSelected={(role) => form.danceRole === role}
        onPress={(danceRole) => change({ danceRole })}
        testID="partner-form-role"
      />
      <ChipChoice
        title="Je cherche"
        options={optionsOf(ROLE_LABELS)}
        isSelected={(role) => form.seekingRole === role}
        onPress={(seekingRole) => change({ seekingRole })}
        testID="partner-form-seeking"
      />
      <ChipChoice
        title="Mon objectif"
        options={optionsOf(GOAL_LABELS)}
        isSelected={(goal) => form.goal === goal}
        onPress={(goal) => change({ goal })}
        testID="partner-form-goal"
      />
      <FormField
        theme={theme}
        label="Ma taille (cm)"
        hint="En centimètres, par exemple 170"
        value={form.height}
        onChangeText={(height) => change({ height })}
        keyboardType="decimal-pad"
        maxLength={6}
        testID="partner-form-height"
      />
      <View style={styles.heights}>
        <View style={styles.fill}>
          <FormField
            theme={theme}
            label="Partenaire, taille min."
            hint="En centimètres, facultatif"
            value={form.minHeight}
            onChangeText={(minHeight) => change({ minHeight })}
            keyboardType="decimal-pad"
            maxLength={6}
            testID="partner-form-min-height"
          />
        </View>
        <View style={styles.fill}>
          <FormField
            theme={theme}
            label="Taille max."
            hint="Taille maximale du partenaire en centimètres, facultatif"
            value={form.maxHeight}
            onChangeText={(maxHeight) => change({ maxHeight })}
            keyboardType="decimal-pad"
            maxLength={6}
            testID="partner-form-max-height"
          />
        </View>
      </View>
      <ChipChoice
        title="Ma région"
        options={REGION_OPTIONS}
        isSelected={(region) => form.region === region}
        onPress={(region) => change({ region })}
        testID="partner-form-region"
      />
      <FormField
        theme={theme}
        label="À propos (facultatif)"
        hint="Présentez-vous en quelques mots"
        value={form.about}
        onChangeText={(about) => change({ about })}
        multiline
        maxLength={ABOUT_MAX}
        style={styles.about}
        testID="partner-form-about"
      />
      <View style={styles.visible}>
        <View style={styles.fill}>
          <AppText variant="body" weight="600">
            Profil visible
          </AppText>
          <AppText variant="caption">
            Masqué, il n'est plus montré et vous ne voyez plus les autres. Vos
            discussions restent ouvertes.
          </AppText>
        </View>
        <Switch
          value={form.visible}
          onValueChange={(visible) => change({ visible })}
          trackColor={{ true: theme.primaryFill, false: theme.border }}
          accessibilityLabel="Profil visible"
          accessibilityHint="Montre ou masque votre profil après enregistrement"
          testID="partner-form-visible"
        />
      </View>
      <AppText variant="caption" style={styles.rules}>
        {RULES}
      </AppText>
      {message && (
        <AppText
          variant="body"
          color={message.failed ? theme.dangerText : theme.successText}
          accessibilityLiveRegion="polite"
          style={styles.message}
          testID="partner-form-message"
        >
          {message.text}
        </AppText>
      )}
      <AppButton
        title="Enregistrer"
        onPress={submit}
        loading={save.isPending}
        testID="partner-form-save"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  heights: { flexDirection: "row", alignItems: "flex-end", gap: 12 },
  about: { minHeight: 96, textAlignVertical: "top" },
  visible: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginVertical: 8,
  },
  rules: { marginVertical: 12 },
  message: { marginBottom: 12 },
});
