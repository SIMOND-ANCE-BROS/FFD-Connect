import { FlashList } from "@shopify/flash-list";
import { useQuery } from "@tanstack/react-query";
import { Calendar, ExternalLink, MapPin, UserRound } from "lucide-react-native";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import {
  WorkshopsApi,
  type WorkshopDto,
} from "../../../services/api/workshops-api";
import { queryKeys } from "../../../services/queryKeys";
import { joinA11yLabel } from "../../../utils/a11y";
import {
  normalizeExternalUrl,
  openExternalUrl,
} from "../../../utils/externalUrl";
import { useCompetitionRepository } from "../context/CompetitionContext";
import { pollSyncCompletion } from "../hooks/useCompetitionsLogic";
import { formatParisRange } from "../utils/competitionCard";
import { matchesSearch } from "../../../utils/searchText";

interface Props {
  search: string;
  /** Height of the pinned header the list scrolls under. */
  topInset: number;
}

/** Upcoming workshops of the federal calendar (#1344): information only. */
export const WorkshopsList = ({ search, topInset }: Props) => {
  const { theme } = useTheme();
  const { syncCompetitions } = useCompetitionRepository();
  const { data, isLoading, isError, isPaused, refetch } = useQuery({
    queryKey: queryKeys.workshops,
    queryFn: () => WorkshopsApi.getUpcoming(),
    staleTime: 5 * 60_000,
  });
  const [refreshing, setRefreshing] = useState(false);

  const workshops = useMemo(
    () =>
      (data ?? []).filter(({ title, city, organizer }) =>
        matchesSearch(search, title, city ?? "", organizer ?? ""),
      ),
    [data, search],
  );

  // Pulling the list reads the federal calendar again, workshops included.
  const refresh = async () => {
    setRefreshing(true);
    try {
      const sync = await syncCompetitions();
      if (sync) await pollSyncCompletion(sync.jobId);
    } catch {
      // The workshops already on the server are still worth reading.
    }
    await refetch();
    setRefreshing(false);
  };

  const renderItem = ({ item }: { item: WorkshopDto }) => {
    const dates = formatParisRange(item.startsAt, item.endsAt);
    const url = normalizeExternalUrl(item.url);
    return (
      <TouchableOpacity
        testID={`workshop-${item.id}`}
        accessible
        accessibilityRole={url ? "link" : "text"}
        accessibilityLabel={joinA11yLabel([
          item.title,
          dates,
          item.city,
          item.organizer,
        ])}
        accessibilityHint={url ? "Ouvre la page de l'organisateur" : undefined}
        activeOpacity={0.7}
        disabled={!url}
        onPress={() => {
          openExternalUrl(url).catch(() => {});
        }}
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <AppText variant="h3" color={theme.text} numberOfLines={3}>
          {item.title}
        </AppText>
        <InfoRow Icon={Calendar} text={dates} />
        {item.city ? <InfoRow Icon={MapPin} text={item.city} /> : null}
        {item.organizer ? (
          <InfoRow Icon={UserRound} text={item.organizer} />
        ) : null}
        {url ? (
          <InfoRow Icon={ExternalLink} text="Page de l'organisateur" />
        ) : null}
      </TouchableOpacity>
    );
  };

  const renderEmpty = () => {
    if (isLoading && !isPaused) {
      return (
        <View style={styles.empty} testID="workshops-loading">
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      );
    }
    // Offline, the request is paused: neither loading nor an empty list.
    if (!data && (isError || isPaused)) {
      return (
        <View style={styles.empty}>
          <AppText variant="body" align="center" color={theme.textSecondary}>
            Impossible de charger les stages. Vérifiez votre connexion, puis
            réessayez.
          </AppText>
          <AppButton title="Réessayer" onPress={() => void refetch()} />
        </View>
      );
    }
    return (
      <View style={styles.empty}>
        <AppText variant="body" align="center" color={theme.textSecondary}>
          {search.trim()
            ? "Aucun stage ne correspond à cette recherche."
            : "Aucun stage à venir dans le calendrier de la fédération."}
        </AppText>
      </View>
    );
  };

  return (
    <FlashList
      testID="workshops"
      data={workshops}
      keyExtractor={(item: WorkshopDto) => item.id}
      renderItem={renderItem}
      contentContainerStyle={{ paddingTop: topInset, paddingBottom: 16 }}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          progressViewOffset={topInset}
          onRefresh={refresh}
          tintColor={theme.primary}
        />
      }
      ListEmptyComponent={renderEmpty()}
    />
  );
};

const InfoRow = ({ Icon, text }: { Icon: typeof Calendar; text: string }) => {
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      <Icon size={16} color={theme.textSecondary} />
      <AppText variant="body" color={theme.textSecondary} style={styles.text}>
        {text}
      </AppText>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  text: { flexShrink: 1 },
  empty: { padding: 40, alignItems: "center", gap: 16 },
});
