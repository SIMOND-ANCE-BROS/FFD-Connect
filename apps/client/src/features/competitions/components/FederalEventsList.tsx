import { FlashList } from "@shopify/flash-list";
import {
  Calendar,
  CalendarPlus,
  ExternalLink,
  MapPin,
  Share2,
  Tag,
  UserRound,
} from "lucide-react-native";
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
import type { FederalEventDto } from "../../../services/api/federal-events-api";
import { joinA11yLabel } from "../../../utils/a11y";
import {
  normalizeExternalUrl,
  openExternalUrl,
} from "../../../utils/externalUrl";
import { useCompetitionRepository } from "../context/CompetitionContext";
import { pollSyncCompletion } from "../hooks/useCompetitionsLogic";
import { eventTypeOf, useFederalEvents } from "../hooks/useFederalEvents";
import { addFederalEventToCalendar } from "../utils/addToCalendar";
import { formatParisRange } from "../utils/competitionCard";
import { shareEvent } from "../utils/shareEvent";
import { matchesSearch } from "../../../utils/searchText";

interface Props {
  search: string;
  /** Null: every type. A type gone from the calendar filters nothing. */
  type: string | null;
  /** Height of the pinned header the list scrolls under. */
  topInset: number;
  /** Filters that scroll with the list, when too little height to pin them. */
  header?: React.ReactElement | null;
}

/**
 * Upcoming events of the federal calendar but the competitions (#1344, #1443):
 * information only.
 */
export const FederalEventsList = ({
  search,
  type,
  topInset,
  header,
}: Props) => {
  const { theme } = useTheme();
  const { syncCompetitions } = useCompetitionRepository();
  const { data, types, isLoading, isError, isPaused, refetch } =
    useFederalEvents();
  const shownType = type !== null && types.includes(type) ? type : null;
  const [refreshing, setRefreshing] = useState(false);

  const events = useMemo(
    () =>
      (data ?? []).filter(
        (event) =>
          (shownType === null || eventTypeOf(event) === shownType) &&
          matchesSearch(
            search,
            event.title,
            event.city ?? "",
            event.organizer ?? "",
          ),
      ),
    [data, search, shownType],
  );

  // Pulling the list reads the federal calendar again, these events included.
  const refresh = async () => {
    setRefreshing(true);
    try {
      const sync = await syncCompetitions();
      if (sync) await pollSyncCompletion(sync.jobId);
    } catch {
      // The events already on the server are still worth reading.
    }
    await refetch();
    setRefreshing(false);
  };

  const renderItem = ({ item }: { item: FederalEventDto }) => {
    const dates = formatParisRange(item.startsAt, item.endsAt);
    const url = normalizeExternalUrl(item.url);
    return (
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <TouchableOpacity
          testID={`federal-event-${item.id}`}
          accessible
          accessibilityRole={url ? "link" : "text"}
          accessibilityLabel={joinA11yLabel([
            item.title,
            item.type,
            dates,
            item.city,
            item.organizer,
          ])}
          accessibilityHint={
            url ? "Ouvre la page de l'organisateur" : undefined
          }
          activeOpacity={0.7}
          disabled={!url}
          onPress={() => {
            openExternalUrl(url).catch(() => {});
          }}
          style={styles.info}
        >
          <AppText variant="h3" color={theme.text} numberOfLines={3}>
            {item.title}
          </AppText>
          {item.type ? <InfoRow Icon={Tag} text={item.type} /> : null}
          <InfoRow Icon={Calendar} text={dates} />
          {item.city ? <InfoRow Icon={MapPin} text={item.city} /> : null}
          {item.organizer ? (
            <InfoRow Icon={UserRound} text={item.organizer} />
          ) : null}
          {url ? (
            <InfoRow Icon={ExternalLink} text="Page de l'organisateur" />
          ) : null}
        </TouchableOpacity>
        <View style={[styles.actions, { borderTopColor: theme.border }]}>
          <CardAction
            Icon={CalendarPlus}
            label="Agenda"
            a11yLabel={`Ajouter ${item.title} à mon agenda`}
            a11yHint="Crée l'événement dans le calendrier du téléphone"
            testID={`federal-event-calendar-${item.id}`}
            onPress={() => void addFederalEventToCalendar(item)}
          />
          <CardAction
            Icon={Share2}
            label="Partager"
            a11yLabel={`Partager ${item.title}`}
            a11yHint="Ouvre le partage du téléphone"
            testID={`federal-event-share-${item.id}`}
            onPress={() =>
              void shareEvent({
                title: item.title,
                startsAt: item.startsAt,
                endsAt: item.endsAt,
                place: item.city,
                url,
              })
            }
          />
        </View>
      </View>
    );
  };

  const renderEmpty = () => {
    if (isLoading && !isPaused) {
      return (
        <View style={styles.empty} testID="federal-events-loading">
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      );
    }
    // Offline, the request is paused: neither loading nor an empty list.
    if (!data && (isError || isPaused)) {
      return (
        <View style={styles.empty}>
          <AppText variant="body" align="center" color={theme.textSecondary}>
            Impossible de charger les événements. Vérifiez votre connexion, puis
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
            ? shownType
              ? `Aucun événement de type « ${shownType} » ne correspond à cette recherche.`
              : "Aucun événement ne correspond à cette recherche."
            : "Aucun événement à venir dans le calendrier de la fédération."}
        </AppText>
      </View>
    );
  };

  return (
    <FlashList
      testID="federal-events"
      data={events}
      keyExtractor={(item: FederalEventDto) => item.id}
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

const CardAction = ({
  Icon,
  label,
  a11yLabel,
  a11yHint,
  testID,
  onPress,
}: {
  Icon: typeof Calendar;
  label: string;
  a11yLabel: string;
  a11yHint: string;
  testID: string;
  onPress: () => void;
}) => {
  const { theme } = useTheme();
  return (
    <TouchableOpacity
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={a11yHint}
      activeOpacity={0.7}
      onPress={onPress}
      style={styles.action}
    >
      <Icon size={18} color={theme.primary} />
      <AppText variant="button" color={theme.primary}>
        {label}
      </AppText>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    marginHorizontal: 16,
    marginBottom: 16,
  },
  info: { padding: 16, gap: 8 },
  actions: {
    flexDirection: "row",
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  action: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  text: { flexShrink: 1 },
  empty: { padding: 40, alignItems: "center", gap: 16 },
});
