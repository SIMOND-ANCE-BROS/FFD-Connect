import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { ChevronRight, ExternalLink } from "lucide-react-native";
import React, { useMemo, useState } from "react";
import { SectionList, StyleSheet, TouchableOpacity, View } from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import type { WdsfCompetitionDto } from "../../../services/api/wdsf-events-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { openExternalUrl } from "../../../utils/externalUrl";
import { WdsfStatusView } from "../components/WdsfStatusView";
import { useWdsfEvent } from "../hooks/useWdsf";
import {
  competitionTitle,
  formatWdsfDay,
  formatWdsfRange,
  hasWdsfResults,
  placeLabel,
  wdsfStatusLabel,
} from "../utils/wdsf";

type Props = NativeStackScreenProps<RootStackParamList, "WdsfEvent">;

/** A WDSF event: its competitions, day by day (#1185). */
export const WdsfEventScreen = ({ route, navigation }: Props) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 68);
  const { data, isLoading, isUnavailable, refetch } = useWdsfEvent(
    route.params.eventId,
  );
  const event = data?.event;

  const sections = useMemo(() => {
    const byDay = new Map<string, WdsfCompetitionDto[]>();
    for (const competition of event?.competitions ?? []) {
      byDay.set(competition.date, [
        ...(byDay.get(competition.date) ?? []),
        competition,
      ]);
    }
    return [...byDay].map(([day, list]) => ({ day, data: list }));
  }, [event]);

  const renderItem = ({ item }: { item: WdsfCompetitionDto }) => {
    const opens = hasWdsfResults(item.status);
    const title = competitionTitle(item.name);
    const status = wdsfStatusLabel(item);
    return (
      <TouchableOpacity
        testID={`wdsf-competition-${item.id}`}
        accessible
        accessibilityRole={opens ? "button" : "text"}
        accessibilityLabel={joinA11yLabel([title, status])}
        accessibilityHint={opens ? "Ouvre le classement" : undefined}
        disabled={!opens}
        activeOpacity={0.7}
        onPress={() =>
          navigation.navigate("WdsfResults", { competitionId: item.id })
        }
        style={[
          styles.row,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View style={styles.rowText}>
          <AppText variant="body" weight="600" color={theme.text}>
            {title}
          </AppText>
          <AppText
            variant="caption"
            color={
              item.status === "CANCELLED"
                ? theme.dangerText
                : theme.textSecondary
            }
          >
            {status}
          </AppText>
        </View>
        {opens ? <ChevronRight size={20} color={theme.textSecondary} /> : null}
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <SectionList
        sections={sections}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        renderSectionHeader={({ section }) => (
          <AppText
            variant="button"
            color={theme.textSecondary}
            accessibilityRole="header"
            style={styles.day}
          >
            {formatWdsfDay(section.day)}
          </AppText>
        )}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{
          paddingTop: headerH,
          paddingBottom: insets.bottom + 24,
        }}
        ListHeaderComponent={
          event ? (
            <View style={styles.intro}>
              <AppText variant="body" color={theme.textSecondary}>
                {formatWdsfRange(event.startDate, event.endDate)}
              </AppText>
              {event.officialUrl ? (
                <TouchableOpacity
                  testID="wdsf-official-link"
                  accessibilityRole="link"
                  style={styles.link}
                  onPress={() => {
                    openExternalUrl(event.officialUrl).catch(() => {});
                  }}
                >
                  <ExternalLink size={16} color={theme.primary} />
                  <AppText variant="body" weight="600" color={theme.primary}>
                    Page officielle de l'événement
                  </AppText>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <WdsfStatusView
            isLoading={isLoading}
            isUnavailable={isUnavailable}
            emptyMessage="Aucune épreuve publiée pour cet événement."
            onRetry={() => {
              refetch().catch(() => {});
            }}
          />
        }
      />
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title={event ? placeLabel(event) : "Événement WDSF"}
        onHeightChange={setHeaderH}
        left={<BackButton onPress={() => navigation.goBack()} />}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  intro: { paddingHorizontal: 16, gap: 4 },
  link: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 44,
  },
  day: { marginHorizontal: 16, marginTop: 16, marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 56,
    marginHorizontal: 16,
    marginBottom: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  rowText: { flex: 1, gap: 4 },
});
