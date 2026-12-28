import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { MessageCircle, WifiOff } from "lucide-react-native";
import React from "react";
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { AppText } from "../../../components/AppText";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import type { PartnerSearchMatchDto } from "../../../services/api/partner-search-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { PartnerNotice } from "../components/PartnerNotice";
import { PartnerPhoto } from "../components/PartnerPhoto";
import { PartnerScreen } from "../components/PartnerScreen";
import { usePartnerMatches } from "../hooks/usePartnerSearch";
import { shortDate } from "../utils/partnerSearchCopy";

type Props = NativeStackScreenProps<RootStackParamList, "PartnerMatches">;

/** People who chose me and whom I chose, latest message first. */
export const PartnerMatchesScreen: React.FC<Props> = ({ navigation }) => {
  const { theme } = useTheme();
  const { data, isLoading, isRefetching, refetch, error } = usePartnerMatches({
    freshMs: 2_000,
  });

  return (
    <PartnerScreen title="Mes discussions" onBack={() => navigation.goBack()}>
      {(headerH) => (
        <FlatList
          data={data ?? []}
          keyExtractor={(match) => match.id}
          contentContainerStyle={[styles.list, { paddingTop: headerH }]}
          refreshControl={
            <RefreshControl
              refreshing={isRefetching}
              progressViewOffset={headerH}
              onRefresh={() => void refetch()}
              tintColor={theme.primary}
            />
          }
          ListEmptyComponent={
            isLoading ? (
              <ScreenLoader testID="partner-matches-loading" />
            ) : error ? (
              <PartnerNotice
                Icon={WifiOff}
                title="Chargement impossible"
                text={error.message}
                action={{ title: "Réessayer", onPress: () => void refetch() }}
                testID="partner-matches-error"
              />
            ) : (
              <PartnerNotice
                Icon={MessageCircle}
                title="Pas encore de discussion"
                text="Une discussion s'ouvre quand vous vous êtes choisis tous les deux."
                testID="partner-matches-empty"
              />
            )
          }
          renderItem={({ item }) => (
            <MatchRow
              match={item}
              onPress={() =>
                navigation.navigate("PartnerConversation", {
                  matchId: item.id,
                })
              }
            />
          )}
          testID="partner-matches-list"
        />
      )}
    </PartnerScreen>
  );
};

function preview({ closed, lastMessage }: PartnerSearchMatchDto): string {
  if (closed) return "Discussion terminée";
  if (!lastMessage) return "Dites bonjour !";
  return `${lastMessage.mine ? "Vous : " : ""}${lastMessage.body}`;
}

function MatchRow({
  match,
  onPress,
}: {
  match: PartnerSearchMatchDto;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const text = preview(match);
  const date = shortDate(match.lastActivityAt);
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={joinA11yLabel([
        match.displayName,
        match.unread && "message non lu",
        text,
        date,
      ])}
      accessibilityHint="Ouvre la discussion"
      testID={`partner-match-${match.id}`}
      style={[styles.row, { borderBottomColor: theme.border }]}
    >
      <PartnerPhoto
        photoId={match.profile?.photoIds[0]}
        label={`Photo de ${match.displayName}`}
        iconSize={28}
        style={styles.photo}
      />
      <View style={styles.texts}>
        <AppText variant="body" weight={match.unread ? "bold" : "600"}>
          {match.displayName}
        </AppText>
        <AppText
          variant="caption"
          numberOfLines={1}
          weight={match.unread ? "bold" : undefined}
          color={match.unread ? theme.text : theme.textSecondary}
        >
          {text}
        </AppText>
      </View>
      <View style={styles.aside}>
        <AppText variant="caption">{date}</AppText>
        {match.unread && (
          <View
            style={[styles.unread, { backgroundColor: theme.primary }]}
            testID={`partner-unread-${match.id}`}
          />
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  list: { flexGrow: 1, paddingHorizontal: 16, paddingBottom: 24 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 76,
    borderBottomWidth: 1,
  },
  photo: { width: 56, height: 56, borderRadius: 28 },
  texts: { flex: 1 },
  aside: { alignItems: "flex-end", gap: 8 },
  unread: { width: 10, height: 10, borderRadius: 5 },
});
