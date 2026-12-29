import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import { ChoiceButtons, ChoiceError } from "../components/ChoiceButtons";
import { PartnerPhoto } from "../components/PartnerPhoto";
import { PartnerSafety } from "../components/PartnerSafety";
import { PartnerScreen } from "../components/PartnerScreen";
import { usePartnerChoice } from "../hooks/usePartnerChoice";
import {
  formatHeight,
  GOAL_LABELS,
  levelLabel,
  ROLE_LABELS,
  seekingLabel,
} from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerProfile">;

/**
 * Somebody's profile. From the search, it can be chosen; from a conversation
 * (`matchId`), it already was.
 */
export const PartnerProfileScreen: React.FC<Props> = ({
  navigation,
  route,
}) => {
  const { theme } = useTheme();
  const { card, matchId } = route.params;
  const { decide, error, isPending } = usePartnerChoice((_card, opened) => {
    if (opened) navigation.replace("PartnerMatch", { matchId: opened, card });
    else navigation.goBack();
  });
  const facts = [
    ["Danses", card.levels.map(levelLabel).join("\n")],
    ["Rôle", ROLE_LABELS[card.danceRole]],
    ["Cherche", seekingLabel(card)],
    ["Objectif", GOAL_LABELS[card.goal]],
    ["Taille", formatHeight(card.heightCm)],
    ["Région", card.region],
  ] as const;
  // One empty frame when there is no photo.
  const photos: (string | undefined)[] = card.photoIds.length
    ? card.photoIds
    : [undefined];

  return (
    <PartnerScreen title={card.displayName} onBack={() => navigation.goBack()}>
      {(headerH) => (
        <>
          <ScrollView
            // Also rules the report form: « Annuler » took two taps (#1490).
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, { paddingTop: headerH }]}
            testID="partner-profile"
          >
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.photos}
            >
              {photos.map((photoId, index) => (
                <PartnerPhoto
                  key={photoId ?? "none"}
                  photoId={photoId}
                  label={`Photo ${index + 1} de ${card.displayName}`}
                  style={styles.photo}
                />
              ))}
            </ScrollView>
            <AppText variant="caption">Adulte, licence FFD valide</AppText>
            <View
              style={[
                styles.facts,
                { backgroundColor: theme.surface, borderColor: theme.border },
              ]}
            >
              {facts.map(([label, value]) => (
                <View key={label} style={styles.fact} accessible>
                  <AppText variant="caption" style={styles.factLabel}>
                    {label}
                  </AppText>
                  <AppText variant="body" style={styles.factValue}>
                    {value}
                  </AppText>
                </View>
              ))}
            </View>
            {card.about ? (
              <View style={styles.about}>
                <AppText variant="h3" accessibilityRole="header">
                  À propos
                </AppText>
                <AppText variant="body">{card.about}</AppText>
              </View>
            ) : null}
            <PartnerSafety
              target={matchId ? { matchId } : { profileId: card.profileId }}
              displayName={card.displayName}
              onGone={() =>
                navigation.popTo(matchId ? "PartnerMatches" : "PartnerSearch")
              }
            />
          </ScrollView>
          {!matchId && (
            <>
              <ChoiceError text={error} />
              <ChoiceButtons
                displayName={card.displayName}
                disabled={isPending}
                onChoose={(liked) => decide(card, liked)}
              />
            </>
          )}
        </>
      )}
    </PartnerScreen>
  );
};

const styles = StyleSheet.create({
  content: { gap: 16, paddingHorizontal: 16, paddingBottom: 24 },
  photos: { gap: 12 },
  photo: { width: 270, height: 340, borderRadius: 20 },
  facts: { padding: 16, borderRadius: 16, borderWidth: 1, gap: 12 },
  fact: { flexDirection: "row", gap: 12 },
  factLabel: { width: 84, marginTop: 3 },
  factValue: { flex: 1 },
  about: { gap: 4 },
});
