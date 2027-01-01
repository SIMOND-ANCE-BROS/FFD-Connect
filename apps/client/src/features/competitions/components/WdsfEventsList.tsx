import { FlashList } from "@shopify/flash-list";
import { Calendar, Trophy } from "lucide-react-native";
import React, { useMemo, useState } from "react";
import {
  RefreshControl,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { AppText } from "../../../components/AppText";
import { useTheme } from "../../../context/ThemeContext";
import type {
  WdsfEventSummaryDto,
  WdsfPeriod,
} from "../../../services/api/wdsf-events-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { matchesSearch } from "../../../utils/searchText";
import { useWdsfEvents } from "../hooks/useWdsf";
import {
  competitionCountLabel,
  formatWdsfRange,
  placeLabel,
} from "../utils/wdsf";
import { WdsfStatusView } from "./WdsfStatusView";

interface Props {
  period: WdsfPeriod;
  search: string;
  /** Height of the pinned header the list scrolls under. */
  topInset: number;
  /** Filters that scroll with the list, when too little height to pin them. */
  header?: React.ReactElement | null;
  onOpen: (eventId: string) => void;
}

/** WDSF events (international calendar, #1185). */
export const WdsfEventsList = ({
  period,
  search,
  topInset,
  header,
  onOpen,
}: Props) => {
  const { theme } = useTheme();
  const { data, isLoading, isUnavailable, refetch } = useWdsfEvents(period);
  const [refreshing, setRefreshing] = useState(false);

  const events = useMemo(
    () =>
      (data?.events ?? []).filter((event) =>
        matchesSearch(search, placeLabel(event), event.country),
      ),
    [data, search],
  );

  const refresh = () => {
    setRefreshing(true);
    refetch()
      .catch(() => {})
      .finally(() => setRefreshing(false));
  };

  const renderItem = ({ item }: { item: WdsfEventSummaryDto }) => {
    const dates = formatWdsfRange(item.startDate, item.endDate);
    const count = competitionCountLabel(item.competitionCount);
    const results =
      item.resultCount > 0
        ? `${item.resultCount} classement${item.resultCount > 1 ? "s" : ""}`
        : null;
    return (
      <TouchableOpacity
        testID={`wdsf-event-${item.id}`}
        accessible
        accessibilityRole="button"
        accessibilityLabel={joinA11yLabel([
          placeLabel(item),
          dates,
          count,
          results,
        ])}
        accessibilityHint="Ouvre les épreuves de l'événement"
        activeOpacity={0.7}
        onPress={() => onOpen(item.id)}
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <AppText variant="h3" color={theme.text} numberOfLines={2}>
          {placeLabel(item)}
        </AppText>
        <View style={styles.row}>
          <Calendar size={16} color={theme.textSecondary} />
          <AppText variant="body" color={theme.textSecondary}>
            {dates}
          </AppText>
        </View>
        <View style={styles.row}>
          <Trophy size={16} color={theme.textSecondary} />
          <AppText variant="body" color={theme.textSecondary}>
            {results ? `${count}, ${results}` : count}
          </AppText>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <FlashList
      testID="wdsf-events"
      data={events}
      keyExtractor={(item: WdsfEventSummaryDto) => item.id}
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
      ListHeaderComponent={header}
      ListEmptyComponent={
        <WdsfStatusView
          isLoading={isLoading}
          isUnavailable={isUnavailable}
          emptyMessage={
            search.trim()
              ? "Aucun événement international ne correspond à cette recherche."
              : "Aucun événement international sur cette période."
          }
          onRetry={refresh}
        />
      }
      ListFooterComponent={
        events.length > 0 ? (
          <AppText
            variant="caption"
            align="center"
            color={theme.textSecondary}
            style={styles.source}
          >
            Source : World DanceSport Federation (WDSF)
          </AppText>
        ) : null
      }
    />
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
  source: { marginVertical: 8 },
});
