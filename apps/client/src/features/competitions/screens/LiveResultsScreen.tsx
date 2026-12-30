import { useIsFocused } from "@react-navigation/native";
import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Activity, Trophy } from "lucide-react-native";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  RefreshControl,
  SectionList,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { SearchBar } from "../../../components/SearchBar";
import { WRAP_FROM_SCALE } from "../../../components/WrappingText";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import { joinA11yLabel } from "../../../utils/a11y";
import { announce } from "../../../utils/announce";
import { getPodiumStyle, isPodiumRank } from "../../../utils/podium";
import { matchesSearch } from "../../../utils/searchText";
import { Result } from "../context/CompetitionContext";
import {
  ResultSection,
  useLiveResultsLogic,
} from "../hooks/useLiveResultsLogic";

type Props = NativeStackScreenProps<RootStackParamList, "LiveResults">;

/** The rank badge grows with the text up to 200 % (#22), next to the name. */
const BADGE_TEXT_MAX_SCALE = 2;

/**
 * Trophy ink on the metallic podium fills: the dark ink getPodiumStyle gives
 * (white was 1.4:1 on gold, 1.8:1 on silver). Same in CareerScreen and
 * ViewCareerScreen, which mirror this badge.
 */
const PODIUM_INK = getPodiumStyle(1, "").textColor;

/** Spoken rank: "1re place", "5e place". */
export function spokenRank(rank: number): string {
  return rank === 1 ? "1re place" : `${rank}e place`;
}

/** « Dossard 12 · Club de danse », empty when neither is published. */
export function resultDetailLine({ bib, club }: Result["details"]): string {
  const text = (value: unknown) =>
    typeof value === "string" ? value.trim() : "";
  return [text(bib) && `Dossard ${text(bib)}`, text(club)]
    .filter(Boolean)
    .join(" · ");
}

/** One result read as a single sentence by VoiceOver / TalkBack. */
export function resultAccessibilityLabel(item: Result): string {
  const rawName =
    item.details.participant ?? item.details.name ?? "Participant";
  const name = rawName.replace(/^Couple\s+/i, "");
  const { status, marks } = item.details;
  if (status === "QUALIFIED") {
    return joinA11yLabel([
      name,
      "qualifié",
      spokenRank(item.ranking),
      resultDetailLine(item.details),
    ]);
  }
  if (status === "ELIMINATED") {
    return joinA11yLabel([
      name,
      "éliminé",
      marks !== undefined && `${marks} croix`,
      resultDetailLine(item.details),
    ]);
  }
  return joinA11yLabel([
    name,
    spokenRank(item.ranking),
    resultDetailLine(item.details),
  ]);
}

/** "1 nouveau résultat" / "3 nouveaux résultats". */
export function newResultsMessage(count: number): string {
  return count > 1
    ? `${count} nouveaux résultats`
    : `${count} nouveau résultat`;
}

export const LiveResultsScreen = ({ route, navigation }: Props) => {
  const {
    competitionId,
    eventId,
    eventLabel: openedLabel,
    live = false,
  } = route.params;
  const isFocused = useIsFocused();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // The badge already gives the rank: with a large text, repeating it on the
  // right breaks the names in the middle of a word (#22).
  const largeText = useWindowDimensions().fontScale >= WRAP_FROM_SCALE;
  const [headerH, setHeaderH] = useState(insets.top + 110);
  const [searchQuery, setSearchQuery] = useState("");

  const { state, actions } = useLiveResultsLogic({
    competitionId,
    eventId,
    // « Toutes les épreuves » opens above this screen: one of them polls.
    live: live && isFocused,
  });
  const { sections, refreshing, eventLabel, loadFailed } = state;
  const { loadResults } = actions;

  // Results are polled: voice the arrivals once per refresh (not each row),
  // and never on the first load (the user is reading the list already).
  const knownIds = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = sections.flatMap((section) => section.data.map((r) => r.id));
    const known = knownIds.current;
    if (known && known.size > 0) {
      const added = ids.filter((id) => !known.has(id)).length;
      if (added > 0) announce(newResultsMessage(added));
    }
    if (ids.length > 0) knownIds.current = new Set(ids);
    else if (!known) knownIds.current = new Set();
  }, [sections]);

  // Filtre local par nom de couple / compétiteur.
  const filteredSections = useMemo(() => {
    if (!searchQuery.trim()) return sections;
    return sections
      .map((section) => ({
        ...section,
        data: section.data.filter((r) =>
          matchesSearch(searchQuery, r.details.participant ?? r.details.name),
        ),
      }))
      .filter((section) => section.data.length > 0);
  }, [sections, searchQuery]);

  const emptyText =
    sections.length > 0
      ? {
          title: "Aucun couple trouvé",
          message: "Aucun nom ne correspond à cette recherche.",
        }
      : loadFailed
        ? {
            title: "Résultats non chargés",
            message: "Vérifiez votre connexion, puis réessayez.",
          }
        : live
          ? {
              title: "En attente de résultats",
              message:
                "Les résultats des épreuves en cours apparaîtront ici automatiquement.",
            }
          : {
              title: "Aucun résultat publié",
              message: eventId
                ? "Les résultats de cette épreuve ne sont pas disponibles dans l'app."
                : "Les résultats de cette compétition ne sont pas disponibles dans l'app.",
            };

  const renderHeader = () => (
    <PinnedHeader
      theme={theme}
      isDark={isDark}
      title={
        eventLabel ||
        openedLabel ||
        (live ? "Résultats en direct" : "Résultats")
      }
      onHeightChange={setHeaderH}
      left={<BackButton onPress={() => navigation.goBack()} />}
    >
      {live && (
        <View
          style={styles.liveIndicatorContainer}
          accessible
          accessibilityLabel="Mises à jour en temps réel"
          accessibilityHint="Les nouveaux résultats sont annoncés automatiquement"
        >
          <View style={[styles.liveDot, { backgroundColor: theme.danger }]} />
          <AppText variant="caption" color={theme.textSecondary}>
            Mises à jour en temps réel
          </AppText>
        </View>
      )}
      <SearchBar
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder="Rechercher un couple…"
        testID="live-results-search"
      />
    </PinnedHeader>
  );

  // Single source of the podium → medal-colour mapping: getPodiumStyle
  // (utils/podium.ts). getStatusColor only reaches it for podium ranks, so its
  // backgroundColor is always a medal token (gold/silver/bronze) here.
  const getStatusColor = (status?: string, rank?: number) => {
    if (status === "QUALIFIED") return theme.success; // Green
    if (status === "ELIMINATED") return theme.danger; // Red
    if (rank !== undefined && isPodiumRank(rank)) {
      return getPodiumStyle(rank, theme.primary).backgroundColor;
    }
    return theme.textSecondary;
  };

  const renderSectionHeader = ({
    section: { title, subtitle },
  }: {
    section: ResultSection;
  }) => (
    <View
      style={[
        styles.sectionHeader,
        {
          backgroundColor: theme.background,
          borderBottomColor: theme.border,
        },
      ]}
    >
      <AppText
        variant="h3"
        weight="bold"
        color={theme.primary}
        accessibilityRole="header"
      >
        {title}
      </AppText>
      {!!subtitle && (
        <AppText variant="caption" color={theme.textSecondary}>
          {subtitle}
        </AppText>
      )}
    </View>
  );

  const renderItem = ({ item }: { item: Result }) => {
    const status = item.details.status;
    const isQualified = status === "QUALIFIED";
    const isEliminated = status === "ELIMINATED";
    const isPodium = !status && isPodiumRank(item.ranking);
    const marks = item.details.marks;

    const statusColor = getStatusColor(status, item.ranking);

    // Clean up participant name (remove "Couple " prefix)
    const rawName =
      item.details.participant ?? item.details.name ?? "Participant";
    const participantName = rawName.replace(/^Couple\s+/i, "");
    const detailLine = resultDetailLine(item.details);

    return (
      <View
        style={[
          styles.card,
          { backgroundColor: theme.surface },
          isQualified && styles.qualifiedCard,
          isQualified && { borderLeftColor: theme.success },
          isEliminated && styles.eliminatedCard,
        ]}
        accessible
        accessibilityLabel={resultAccessibilityLabel(item)}
        accessibilityHint="Résultat de la manche"
        testID={`live-result-${item.id}`}
      >
        <View
          style={[
            styles.rankBadge,
            {
              backgroundColor: isPodium
                ? statusColor
                : isQualified
                  ? `${theme.success}20`
                  : theme.surface,
              borderColor: statusColor,
            },
            isPodium ? styles.rankBadgePodium : styles.rankBadgeNormal,
          ]}
        >
          {isPodium ? (
            <Trophy size={20} color={PODIUM_INK} fill={PODIUM_INK} />
          ) : isQualified ? (
            <AppText
              weight="bold"
              style={[styles.rankBadgeText, { color: theme.successText }]}
              maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE}
            >
              Q
            </AppText>
          ) : isEliminated ? (
            <AppText
              weight="bold"
              style={[styles.rankBadgeText, { color: theme.dangerText }]}
              maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE}
            >
              X
            </AppText>
          ) : (
            <AppText
              style={[styles.rankBadgeText, { color: statusColor }]}
              maxFontSizeMultiplier={BADGE_TEXT_MAX_SCALE}
            >
              #{item.ranking}
            </AppText>
          )}
        </View>

        <View style={styles.info}>
          <View style={styles.participantRow}>
            <View style={styles.participantNameContainer}>
              <AppText
                variant="body"
                weight="bold"
                style={[styles.participantName, { color: theme.text }]}
              >
                {participantName}
              </AppText>
              {!!detailLine && (
                <AppText variant="caption" color={theme.textSecondary}>
                  {detailLine}
                </AppText>
              )}
            </View>
            {/* Right Side Status Text */}
            <View
              style={[
                styles.statusContainer,
                !largeText && styles.statusColumn,
              ]}
            >
              {isQualified && (
                <View
                  style={[
                    styles.qualifiedBadge,
                    // White text: deep green in both themes (AA, #22).
                    { backgroundColor: theme.colors.successDeep },
                  ]}
                >
                  <AppText variant="caption" weight="bold" color="white">
                    QUALIFIÉ
                  </AppText>
                </View>
              )}
              {isEliminated && (
                <View
                  style={[
                    styles.eliminatedBadge,
                    { backgroundColor: `${theme.danger}20` },
                  ]}
                >
                  <AppText
                    variant="caption"
                    weight="bold"
                    // Text token: the danger fill was ~4:1 on its tint.
                    style={{ color: theme.dangerText }}
                  >
                    ÉLIMINÉ
                  </AppText>
                  {marks !== undefined && (
                    <AppText
                      variant="caption"
                      style={[
                        styles.eliminatedMarksText,
                        { color: theme.dangerText },
                      ]}
                    >
                      {marks} {marks > 1 ? "croix" : "croix"}
                    </AppText>
                  )}
                </View>
              )}
              {!status && isPodium && (
                // Text ink: the medal colour as text was 1.4:1 (gold on
                // white); the medal stays on the badge next to it.
                <AppText
                  variant="h3"
                  weight="bold"
                  style={{ color: theme.text }}
                >
                  {item.ranking}
                </AppText>
              )}
              {!status && !isPodium && !largeText && (
                <AppText
                  variant="body"
                  weight="bold"
                  style={{ color: theme.textSecondary }}
                >
                  #{item.ranking}
                </AppText>
              )}
            </View>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: theme.background }]}
      edges={["left", "right"]}
    >
      <SectionList
        sections={filteredSections}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            progressViewOffset={headerH}
            onRefresh={() => {
              loadResults().catch(() => {});
            }}
            tintColor={theme.primary}
          />
        }
        // headerH already includes the header's fade tail: no extra offset.
        contentContainerStyle={{ ...styles.list, paddingTop: headerH }}
        stickySectionHeadersEnabled={true}
        ListFooterComponent={
          eventId ? (
            <AppButton
              title="Toutes les épreuves"
              variant="outline"
              // A new screen: it opens at the top, and Back returns here.
              onPress={() =>
                navigation.push("LiveResults", {
                  competitionId,
                  ...(live && { live }),
                })
              }
              accessibilityHint="Affiche les résultats de toute la compétition"
              testID="live-results-all"
            />
          ) : undefined
        }
        ListEmptyComponent={
          // Nothing to say before the first answer.
          refreshing && sections.length === 0 ? undefined : (
            <View style={styles.emptyContainer}>
              <Activity
                size={48}
                color={theme.textSecondary}
                style={styles.emptyIcon}
              />
              <AppText
                color={theme.text}
                align="center"
                variant="h3"
                style={styles.emptyTitle}
                accessibilityRole="header"
              >
                {emptyText.title}
              </AppText>
              <AppText
                variant="body"
                color={theme.textSecondary}
                align="center"
              >
                {emptyText.message}
              </AppText>
              {loadFailed && sections.length === 0 && (
                <AppButton
                  title="Réessayer"
                  onPress={() => {
                    loadResults().catch(() => {});
                  }}
                  accessibilityHint="Charge de nouveau les résultats"
                  style={styles.retry}
                />
              )}
            </View>
          )
        }
      />
      {renderHeader()}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  list: { padding: 16 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOpacity: 0.05,
    shadowRadius: 5,
    elevation: 2,
  },
  rankBadge: {
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 4,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 16,
  },
  info: { flex: 1 },
  emptyContainer: {
    marginVertical: 24,
    alignItems: "center",
    paddingHorizontal: 32,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 8,
    paddingVertical: 10,
  },
  backButton: { padding: 8, flexDirection: "row", alignItems: "center" },
  headerTitleContainer: { alignItems: "center", flex: 1 },
  eventLabel: {
    fontSize: 12,
    fontWeight: "800",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  headerTitle: { fontWeight: "bold", fontSize: 17 },
  liveIndicatorContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
    paddingHorizontal: 16,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3 },
  liveText: { fontSize: 12 },
  headerRightSpacer: { width: 48 },
  sectionHeader: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
  },
  rankBadgeText: { fontSize: 18 },
  participantRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  participantNameContainer: { flex: 1, marginRight: 8 },
  participantName: { fontSize: 17 },
  statusContainer: { alignItems: "flex-end" },
  statusColumn: { minWidth: 80 },
  qualifiedBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
  },
  eliminatedBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 4,
    alignItems: "flex-end",
  },
  eliminatedMarksText: {
    marginTop: 2,
    fontSize: 10,
  },
  emptyIcon: { marginBottom: 12 },
  emptyTitle: { marginBottom: 8 },
  retry: { marginTop: 16 },
  qualifiedCard: { borderLeftWidth: 4 },
  eliminatedCard: { opacity: 0.7 },
  rankBadgePodium: { borderWidth: 0 },
  rankBadgeNormal: { borderWidth: 2 },
});
