import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React from "react";
import { ScrollView, StatusBar, StyleSheet } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import { useSensitiveScreen } from "../../../hooks/useSensitiveScreen";
import { RootStackParamList } from "../../../navigation/types";
import { PartnerPhoto } from "../components/PartnerPhoto";
import { firstNameOf } from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerMatch">;

/** Both chose each other: the conversation is open. */
export const PartnerMatchScreen: React.FC<Props> = ({ navigation, route }) => {
  useSensitiveScreen();
  const { theme } = useTheme();
  const { matchId, card } = route.params;
  const firstName = firstNameOf(card.displayName);
  return (
    <SafeAreaView
      style={[styles.fill, { backgroundColor: theme.background }]}
      testID="partner-match"
    >
      <StatusBar barStyle={theme.statusBarStyle} />
      <ScrollView contentContainerStyle={styles.content}>
        <PartnerPhoto
          photoId={card.photoIds[0]}
          label={`Photo de ${card.displayName}`}
          style={[styles.photo, { borderColor: theme.primary }]}
        />
        <AppText variant="h1" align="center" accessibilityRole="header">
          Vous voulez danser ensemble !
        </AppText>
        <AppText variant="body" align="center" color={theme.textSecondary}>
          {`${firstName} a aussi choisi votre profil. La discussion est ouverte entre vous deux.`}
        </AppText>
        <AppButton
          title={`Écrire à ${firstName}`}
          onPress={() => navigation.replace("PartnerConversation", { matchId })}
          style={styles.button}
          testID="partner-match-write"
        />
        <AppButton
          title="Continuer à chercher"
          variant="ghost"
          onPress={() => navigation.goBack()}
          style={styles.button}
          testID="partner-match-continue"
        />
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
    padding: 24,
  },
  photo: { width: 180, height: 180, borderRadius: 90, borderWidth: 4 },
  button: { alignSelf: "stretch" },
});
