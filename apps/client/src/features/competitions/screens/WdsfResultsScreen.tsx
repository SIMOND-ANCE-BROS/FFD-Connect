import { FlashList } from "@shopify/flash-list";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import React, { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { SearchBar } from "../../../components/SearchBar";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import type { WdsfRankingRowDto } from "../../../services/api/wdsf-events-api";
import { joinA11yLabel } from "../../../utils/a11y";
import { getPodiumStyle } from "../../../utils/podium";
import { matchesSearch } from "../../../utils/searchText";
import { WdsfStatusView } from "../components/WdsfStatusView";
import { useWdsfResults } from "../hooks/useWdsf";
import { competitionTitle, countryLabel, formatWdsfDay } from "../utils/wdsf";
import { spokenRank } from "./LiveResultsScreen";

type Props = NativeStackScreenProps<RootStackParamList, "WdsfResults">;

/** The rank badge grows with the text up to 200 % (#22), next to the name. */
const BADGE_TEXT_MAX_SCALE = 2;

/** Ranking of a WDSF competition, as WDSF publishes it (#1186). */
export const WdsfResultsScreen = ({ route, navigation }: Props) => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [headerH, setHeaderH] = useState(insets.top + 124);
  const [search, setSearch] = useState("");
  const { data, isLoading, isUnavailable, refetch } = useWdsfResults(
    route.params.competitionId,
  );
  const competition = data?.competition;

  const rows = useMemo(
    () =>
      (data?.ranking ?? []).filter((row) =>
        matchesSearch(search, row.name, row.country, countryLabel(row.country)),
      ),
    [data, search],
  );

  const renderItem = ({ item }: { item: WdsfRankingRowDto }) => {
    const podium = getPodiumStyle(item.rank, theme.primary);
    const country = countryLabel(item.country);
    return (
      // eslint-disable-next-line react-native-a11y/has-accessibility-hint -- static content, no action to hint
      <View
        testID={`wdsf-ranking-${item.id}`}
        accessible
        accessibilityLabel={joinA11yLabel([
          spokenRank(item.rank),
          item.name,
          country,
        ])}
        style={[
          styles.row,
          { backgroundColor: theme.surface, borderColor: theme.border },
        ]}
      >
        <View
          style={[styles.badge, { backgroundColor: podium.backgroundColor }]}
        >
          <AppText
            variant="body"
            weight="bold"
            color={podium.textColor}
            maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE}
          >
            {item.rank}
          </AppText>
        </View>
        <View style={styles.rowText}>
          <AppText variant="body" weight="600" color={theme.text}>
            {item.name}
          </AppText>
          {country ? (
            <AppText variant="caption" color={theme.textSecondary}>
              {country}
            </AppText>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={[styles.screen, { backgroundColor: theme.background }]}
    >
      <FlashList
        data={rows}
        keyExtractor={(item: WdsfRankingRowDto) => String(item.id)}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          paddingTop: headerH,
          paddingBottom: insets.bottom + 24,
        }}
        ListHeaderComponent={
          competition ? (
            <View style={styles.intro}>
              <AppText variant="h3" color={theme.text}>
                {competitionTitle(competition.name)}
              </AppText>
              <AppText variant="body" color={theme.textSecondary}>
                {formatWdsfDay(competition.date)}
              </AppText>
              {competition.status === "PROVISIONAL_RESULTS" ? (
                <AppText variant="caption" color={theme.warningText}>
                  Classement provisoire, pas encore confirmé par la WDSF.
                </AppText>
              ) : null}
            </View>
          ) : null
        }
        ListEmptyComponent={
          <WdsfStatusView
            isLoading={isLoading}
            isUnavailable={isUnavailable}
            emptyMessage={
              search.trim()
                ? "Personne ne correspond à cette recherche."
                : "Le classement n'est pas encore publié."
            }
            onRetry={() => {
              refetch().catch(() => {});
            }}
          />
        }
        ListFooterComponent={
          rows.length > 0 ? (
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
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Classement"
        onHeightChange={setHeaderH}
        left={<BackButton onPress={() => navigation.goBack()} />}
      >
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder="Rechercher un danseur, un pays…"
          testID="wdsf-results-search"
        />
      </PinnedHeader>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1 },
  intro: { paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  badge: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: { flex: 1, gap: 2 },
  source: { marginVertical: 8 },
});
