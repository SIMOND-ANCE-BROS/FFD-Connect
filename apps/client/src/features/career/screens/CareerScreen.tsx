import { BottomTabScreenProps } from "@react-navigation/bottom-tabs";
import { CompositeScreenProps } from "@react-navigation/native";
import {
  NativeStackNavigationProp,
  NativeStackScreenProps,
} from "@react-navigation/native-stack";
import {
  Award,
  BookOpen,
  Calendar,
  ChevronRight,
  MapPin,
  Trophy,
  User,
  Users,
} from "lucide-react-native";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { WrappingText } from "../../../components/WrappingText";
import { NotificationBell } from "../../../components/NotificationBell";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { SearchBar } from "../../../components/SearchBar";
import { useAuthRepository } from "../../auth/context/AuthContext";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList, TabParamList } from "../../../navigation/types";
import type {
  CareerPartnership,
  CareerSearchMember,
} from "../../../services/BackendService";
import { BackendService } from "../../../services/BackendService";
import { getPodiumStyle, rankLabel } from "../../../utils/podium";
import {
  registrationStatusColor,
  registrationStatusLabel,
  shownRegistrationStatus,
  spokenRegistrationStatus,
} from "../utils/registrationStatus";
import { useCareerLogic } from "../hooks/useCareerLogic";
import { usePartnerRequests } from "../hooks/usePartnerRequests";
import { PartnerSearchEntry } from "../../partner-search/components/PartnerSearchEntry";
import { PartnerRequestsSection } from "../components/PartnerRequestsSection";
import { CappedList } from "../components/CappedList";
import {
  CareerLoadError,
  NOT_LOADED,
  savedCareerMessage,
} from "../components/CareerLoadError";
import { LevelProgressSection } from "../components/LevelProgressSection";
import { SelectionPathSection } from "../components/SelectionPathSection";
import { ClubMembershipSection } from "../components/ClubMembershipSection";
import { useMyClubMemberships } from "../hooks/useMyClubMemberships";
import { formatDiscipline } from "@ffd-connect/shared";
import { formatParisShortDate } from "../../competitions/utils/competitionCard";
import { joinA11yLabel } from "../../../utils/a11y";
import { useHasCapability } from "../../../stores/capability.store";

type Props = CompositeScreenProps<
  BottomTabScreenProps<TabParamList, "Career">,
  NativeStackScreenProps<RootStackParamList>
>;

const SEARCH_DEBOUNCE_MS = 350;

export const CareerScreen = ({ navigation }: Props) => {
  const { theme: currentTheme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // Hauteur mesurée de l'en-tête épinglé (titre + recherche) pour caler le
  // paddingTop du contenu. Estimation initiale avant onLayout.
  const [headerH, setHeaderH] = useState(insets.top + 120);
  const auth = useAuthRepository();
  const {
    partnerships,
    registrations,
    results,
    selection,
    levelProgress,
    isFirstLoad,
    refreshing,
    loadError,
    savedAt,
    refresh,
  } = useCareerLogic();
  // Couple requests (#875): the dancer asks, the partner confirms, the club
  // validates.
  const partnerRequests = usePartnerRequests();
  // Season membership of the club (#647), shown when the club offers one.
  const clubMemberships = useMyClubMemberships();

  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CareerSearchMember[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  // The answer to an older text must not replace the results of the current
  // one: every change of text takes a new number.
  const latestSearch = useRef(0);

  useEffect(() => {
    const thisSearch = ++latestSearch.current;
    const isLatest = () => latestSearch.current === thisSearch;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setSearchResults((shown) => (shown.length > 0 ? [] : shown));
      setSearchLoading(false);
      return;
    }
    const search = async () => {
      const config = await auth.getAuthConfig();
      if (!isLatest()) return;
      if (!config.authToken) {
        setSearchResults([]);
        setSearchLoading(false);
        return;
      }
      setSearchLoading(true);
      let found: CareerSearchMember[] = [];
      try {
        found = await BackendService.searchCareerMembers(config.authToken, q);
      } catch {
        // Nothing to show: same as no result.
      }
      if (!isLatest()) return;
      setSearchResults(found);
      setSearchLoading(false);
    };
    const t = setTimeout(() => {
      search().catch(() => {});
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [auth, searchQuery]);

  const currentPartnerships = partnerships.filter((p) => p.isCurrent);
  const pastPartnerships = partnerships.filter((p) => !p.isCurrent);
  const hasCouples = useHasCapability("COUPLE");
  const showPartnerships =
    hasCouples ||
    currentPartnerships.length > 0 ||
    pastPartnerships.length > 0 ||
    partnerRequests.requests.sent.length > 0 ||
    partnerRequests.requests.received.length > 0;

  const openMemberCareer = useCallback(
    (member: CareerSearchMember) => {
      setSearchQuery("");
      setSearchResults([]);
      const userName = `${member.firstName} ${member.lastName}`.trim();
      navigation
        .getParent<NativeStackNavigationProp<RootStackParamList>>()
        .navigate("ViewCareer", {
          userId: member.id,
          userName: userName || undefined,
        });
    },
    [navigation],
  );

  return (
    <SafeAreaView
      style={[styles.container, { backgroundColor: currentTheme.background }]}
      edges={["left", "right"]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      <ScrollView
        testID="career-scroll"
        // Also rules the club form opened from here: one tap on its buttons.
        keyboardShouldPersistTaps="handled"
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingTop: headerH }]}
        scrollEventThrottle={16}
        refreshControl={
          <RefreshControl
            // Pull-to-refresh only: the first load uses the single
            // ScreenLoader below (no second, stacked spinner).
            refreshing={refreshing}
            progressViewOffset={headerH}
            onRefresh={() => {
              refresh().catch(() => {});
              partnerRequests.refetch().catch(() => {});
              clubMemberships.refetch().catch(() => {});
            }}
            tintColor={currentTheme.primary}
          />
        }
      >
        <View style={styles.sectionsWrapper}>
          {isFirstLoad ? (
            <ScreenLoader testID="career-loading" />
          ) : (
            <>
              {loadError && (
                <CareerLoadError
                  message={
                    savedAt
                      ? savedCareerMessage(savedAt)
                      : "Votre carrière n’a pas pu être chargée."
                  }
                  onRetry={() => {
                    refresh().catch(() => {});
                  }}
                />
              )}
              <ClubMembershipSection
                theme={currentTheme}
                campaigns={clubMemberships.campaigns}
                onChoose={clubMemberships.choose}
              />
              {/* Partenariats: hidden without couples in the disciplines
                  (#1026), unless there is something to show. */}
              {showPartnerships && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Users size={22} color={currentTheme.primary} />
                    <AppText
                      variant="h2"
                      accessibilityRole="header"
                      style={[
                        styles.sectionTitle,
                        { color: currentTheme.text },
                      ]}
                    >
                      Partenariats
                    </AppText>
                  </View>
                  {currentPartnerships.length === 0 &&
                  pastPartnerships.length === 0 ? (
                    <AppText
                      variant="body"
                      style={[
                        styles.emptyPartners,
                        { color: currentTheme.textSecondary },
                      ]}
                    >
                      {loadError ? NOT_LOADED : "Aucun partenaire enregistré."}
                    </AppText>
                  ) : (
                    <>
                      {currentPartnerships.map((p) => (
                        <PartnershipCard
                          key={p.id}
                          item={p}
                          theme={currentTheme}
                          isCurrent
                        />
                      ))}
                      {pastPartnerships.map((p) => (
                        <PartnershipCard
                          key={p.id}
                          item={p}
                          theme={currentTheme}
                          isCurrent={false}
                        />
                      ))}
                    </>
                  )}
                  <PartnerSearchEntry
                    onPress={() =>
                      navigation
                        .getParent<
                          NativeStackNavigationProp<RootStackParamList>
                        >()
                        .navigate("PartnerSearch")
                    }
                  />
                  {/* Available with partnerships too: a dancer may change
                    partner. */}
                  <PartnerRequestsSection
                    theme={currentTheme}
                    requests={partnerRequests.requests}
                    busyId={partnerRequests.busyId}
                    loadError={partnerRequests.isError}
                    onRetry={() => {
                      partnerRequests.refetch().catch(() => {});
                    }}
                    onCreate={partnerRequests.createRequest}
                    onRespond={partnerRequests.respondToRequest}
                    onCancel={partnerRequests.cancelRequest}
                  />
                </View>
              )}

              <LevelProgressSection
                theme={currentTheme}
                progress={levelProgress}
              />

              <SelectionPathSection
                theme={currentTheme}
                selection={selection}
              />

              {/* Compétitions (inscriptions) */}
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Calendar size={22} color={currentTheme.primary} />
                  <AppText
                    variant="h2"
                    accessibilityRole="header"
                    style={[styles.sectionTitle, { color: currentTheme.text }]}
                  >
                    Compétitions
                  </AppText>
                </View>
                {registrations.length === 0 ? (
                  <AppText
                    variant="body"
                    style={{ color: currentTheme.textSecondary }}
                  >
                    {loadError
                      ? NOT_LOADED
                      : "Aucune inscription à une compétition."}
                  </AppText>
                ) : (
                  <CappedList
                    items={registrations}
                    noun="inscriptions"
                    renderItem={(r) => (
                      <TouchableOpacity
                        key={r.id}
                        accessibilityRole="button"
                        accessibilityLabel={joinA11yLabel([
                          r.competition.title,
                          spokenRegistrationStatus(r),
                          r.competition.location,
                          formatParisShortDate(r.competition.date),
                          formatDiscipline(r.event.category),
                          r.event.ageGroup,
                          r.bibNumber != null ? `dossard ${r.bibNumber}` : null,
                          r.partnerName ? `avec ${r.partnerName}` : null,
                        ])}
                        accessibilityHint="Ouvre le détail de la compétition"
                        style={[
                          styles.card,
                          {
                            backgroundColor: currentTheme.surface,
                            borderColor: currentTheme.border,
                          },
                        ]}
                        onPress={() =>
                          navigation
                            .getParent<
                              NativeStackNavigationProp<RootStackParamList>
                            >()
                            .navigate("CompetitionDetail", {
                              competitionId: r.competition.id,
                            })
                        }
                        activeOpacity={0.7}
                      >
                        <View style={styles.cardTitleRow}>
                          <WrappingText
                            variant="h3"
                            style={[styles.flex1, { color: currentTheme.text }]}
                          >
                            {r.competition.title}
                          </WrappingText>
                          <View
                            style={[
                              styles.badge,
                              {
                                backgroundColor: registrationStatusColor(
                                  shownRegistrationStatus(r),
                                ),
                              },
                            ]}
                          >
                            <AppText variant="caption" style={styles.badgeText}>
                              {registrationStatusLabel(
                                shownRegistrationStatus(r),
                              )}
                            </AppText>
                          </View>
                        </View>
                        <View style={styles.row}>
                          <MapPin
                            size={14}
                            color={currentTheme.textSecondary}
                          />
                          <AppText
                            variant="caption"
                            style={[
                              styles.iconLabel,
                              { color: currentTheme.textSecondary },
                            ]}
                          >
                            {r.competition.location} ·{" "}
                            {formatParisShortDate(r.competition.date)}
                          </AppText>
                        </View>
                        <AppText
                          variant="caption"
                          style={[
                            styles.subCaption,
                            { color: currentTheme.textSecondary },
                          ]}
                        >
                          {formatDiscipline(r.event.category)} ·{" "}
                          {r.event.ageGroup}
                          {r.bibNumber != null
                            ? ` · Dossard ${r.bibNumber}`
                            : ""}
                          {r.partnerName ? ` · ${r.partnerName}` : ""}
                        </AppText>
                      </TouchableOpacity>
                    )}
                  />
                )}
              </View>

              {/* Résultats & classement */}
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Award size={22} color={currentTheme.primary} />
                  <AppText
                    variant="h2"
                    accessibilityRole="header"
                    style={[styles.sectionTitle, { color: currentTheme.text }]}
                  >
                    Résultats & classement
                  </AppText>
                </View>
                {results.length === 0 ? (
                  <AppText
                    variant="body"
                    style={{ color: currentTheme.textSecondary }}
                  >
                    {loadError
                      ? NOT_LOADED
                      : "Aucun résultat enregistré pour le moment."}
                  </AppText>
                ) : (
                  <CappedList
                    items={results}
                    noun="résultats"
                    renderItem={(r) => {
                      const podium = getPodiumStyle(
                        r.ranking,
                        currentTheme.primaryFill,
                      );
                      return (
                        <TouchableOpacity
                          key={r.id}
                          accessibilityRole="button"
                          accessibilityLabel={joinA11yLabel([
                            r.competition.title,
                            r.totalParticipants
                              ? `classé ${rankLabel(r.ranking)} sur ${r.totalParticipants}`
                              : `classé ${rankLabel(r.ranking)}`,
                            podium.isPodium ? "podium" : null,
                            formatDiscipline(r.event.category),
                            r.event.ageGroup,
                            r.round,
                            formatParisShortDate(r.competition.date),
                          ])}
                          accessibilityHint="Ouvre les résultats de la compétition"
                          style={[
                            styles.card,
                            styles.resultCard,
                            {
                              backgroundColor: currentTheme.surface,
                              borderColor: currentTheme.border,
                            },
                          ]}
                          onPress={() =>
                            navigation
                              .getParent<
                                NativeStackNavigationProp<RootStackParamList>
                              >()
                              .navigate("LiveResults", {
                                competitionId: r.competition.id,
                              })
                          }
                          activeOpacity={0.7}
                        >
                          <View style={styles.resultRow}>
                            <View
                              style={[
                                styles.rankBadge,
                                { backgroundColor: podium.backgroundColor },
                              ]}
                            >
                              {podium.isPodium ? (
                                // Podium badge identical to the LiveResults screen
                                // (same Trophy size/color/fill). Founder decision
                                // from beta QA: mirror the results screen exactly.
                                <Trophy
                                  size={20}
                                  color={podium.textColor}
                                  fill={podium.textColor}
                                />
                              ) : (
                                // Off-podium keeps the historical white-on-primary
                                // rank number (unchanged look for ranks 4+).
                                <AppText
                                  variant="h3"
                                  style={{ color: podium.textColor }}
                                >
                                  {r.ranking}
                                </AppText>
                              )}
                            </View>
                            <View style={styles.resultBody}>
                              <AppText
                                variant="h3"
                                style={{ color: currentTheme.text }}
                              >
                                {r.competition.title}
                              </AppText>
                              <AppText
                                variant="caption"
                                style={{ color: currentTheme.textSecondary }}
                              >
                                {formatDiscipline(r.event.category)} ·{" "}
                                {r.event.ageGroup}
                                {r.round ? ` · ${r.round}` : ""} ·{" "}
                                {formatParisShortDate(r.competition.date)}
                              </AppText>
                              <AppText
                                variant="caption"
                                weight="bold"
                                style={{ color: currentTheme.primary }}
                              >
                                {r.totalParticipants
                                  ? `${rankLabel(r.ranking)} sur ${r.totalParticipants}`
                                  : rankLabel(r.ranking)}
                              </AppText>
                            </View>
                          </View>
                        </TouchableOpacity>
                      );
                    }}
                  />
                )}
              </View>

              {/* Rulebook (#7): bundled with the app, readable offline. */}
              <TouchableOpacity
                testID="career-regulations"
                accessibilityRole="button"
                accessibilityLabel="Règlements de la fédération"
                accessibilityHint="Ouvre la recherche dans les règlements"
                activeOpacity={0.7}
                style={[
                  styles.card,
                  styles.regulations,
                  {
                    backgroundColor: currentTheme.surface,
                    borderColor: currentTheme.border,
                  },
                ]}
                onPress={() =>
                  navigation
                    .getParent<NativeStackNavigationProp<RootStackParamList>>()
                    .navigate("Regulations")
                }
              >
                <BookOpen size={22} color={currentTheme.primary} />
                <View style={styles.flex1}>
                  <AppText variant="h3" style={{ color: currentTheme.text }}>
                    Règlements
                  </AppText>
                  <AppText
                    variant="caption"
                    style={{ color: currentTheme.textSecondary }}
                  >
                    Classes d’âge, épreuves, sélection : cherchez par mot
                  </AppText>
                </View>
                <ChevronRight size={20} color={currentTheme.textSecondary} />
              </TouchableOpacity>
            </>
          )}
        </View>
      </ScrollView>

      {/* En-tête verre FIXE (titre + cloche + recherche membre épinglée) ;
          le contenu défile dessous. */}
      <PinnedHeader
        theme={currentTheme}
        isDark={isDark}
        title="Carrière"
        onHeightChange={setHeaderH}
        right={
          <NotificationBell
            theme={currentTheme}
            isDark={isDark}
            onPress={() =>
              navigation
                .getParent<NativeStackNavigationProp<RootStackParamList>>()
                .navigate("Notifications")
            }
          />
        }
      >
        {/* Même SearchBar + spinner interne que l'impersonation (UX unifiée). */}
        <SearchBar
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Rechercher un membre…"
          loading={searchLoading}
          testID="career-search"
        />
        {searchResults.length > 0 && (
          <View
            style={[
              styles.searchResults,
              {
                backgroundColor: currentTheme.surface,
                borderColor: currentTheme.border,
              },
            ]}
          >
            {searchResults.map((member) => (
              <TouchableOpacity
                key={member.id}
                accessibilityRole="button"
                accessibilityLabel={joinA11yLabel([
                  `${member.firstName} ${member.lastName}`.trim(),
                  member.clubName,
                ])}
                accessibilityHint="Ouvre la carrière de ce membre"
                style={[
                  styles.searchResultItem,
                  { borderColor: currentTheme.border },
                ]}
                onPress={() => openMemberCareer(member)}
                activeOpacity={0.7}
              >
                <User size={18} color={currentTheme.primary} />
                <View style={styles.searchResultText}>
                  <AppText variant="body" style={{ color: currentTheme.text }}>
                    {member.firstName} {member.lastName}
                  </AppText>
                  {member.clubName ? (
                    <AppText
                      variant="caption"
                      style={{ color: currentTheme.textSecondary }}
                    >
                      {member.clubName}
                    </AppText>
                  ) : null}
                </View>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </PinnedHeader>
    </SafeAreaView>
  );
};

// Fills under white captions: deep tones keep them AA in both themes
// (#4CAF50 was 2.8:1, #FF9800 2.2:1, the greys about 2.7:1).
function PartnershipCard({
  item,
  theme,
  isCurrent,
}: {
  item: CareerPartnership;
  theme: {
    text: string;
    textSecondary: string;
    surface: string;
    border: string;
    primary: string;
    primaryFill: string;
  };
  isCurrent: boolean;
}) {
  const name = `${item.partner.firstName} ${item.partner.lastName}`.trim();
  return (
    // One screen-reader stop per partnership (name, "Actuel", club…) instead
    // of one per line. Not interactive, so no child is hidden from Maestro.
    <View
      accessible
      style={[
        styles.card,
        { backgroundColor: theme.surface, borderColor: theme.border },
      ]}
    >
      <View style={styles.partnerRow}>
        <AppText variant="h3" style={{ color: theme.text }}>
          {name}
        </AppText>
        {isCurrent && (
          <View style={[styles.badge, { backgroundColor: theme.primaryFill }]}>
            <AppText variant="caption" style={styles.badgeText}>
              Actuel
            </AppText>
          </View>
        )}
      </View>
      {item.partner.clubName ? (
        <AppText variant="caption" style={{ color: theme.textSecondary }}>
          {item.partner.clubName}
          {item.secondaryClubName ? ` / ${item.secondaryClubName}` : ""}
        </AppText>
      ) : null}
      <AppText
        variant="caption"
        style={[styles.partnerDate, { color: theme.textSecondary }]}
      >
        {isCurrent ? "Depuis " : "Du "}
        {formatParisShortDate(item.startDate)}
        {item.endDate ? ` au ${formatParisShortDate(item.endDate)}` : ""}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchWrapper: {
    position: "relative",
  },
  searchSpinner: {
    position: "absolute",
    right: 30,
    top: 12,
  },
  searchResults: {
    marginHorizontal: 16,
    marginTop: 8,
    marginBottom: 8,
    borderRadius: 12,
    borderWidth: 1,
    maxHeight: 220,
    overflow: "hidden",
  },
  searchResultItem: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
  },
  searchResultText: { flex: 1, marginLeft: 10 },
  scroll: { flex: 1 },
  // Clears the floating tab bar: the last card stays readable.
  scrollContent: { paddingBottom: 140 },
  sectionsWrapper: { paddingHorizontal: 20, paddingTop: 8 },
  section: { marginBottom: 28 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  card: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 10,
  },
  regulations: { flexDirection: "row", alignItems: "center", gap: 12 },
  cardTitleRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 4,
  },
  row: { flexDirection: "row", alignItems: "center", marginTop: 4 },
  partnerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  badge: {
    alignSelf: "flex-start",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  badgeText: { color: "#fff" },
  resultCard: {},
  resultRow: { flexDirection: "row", alignItems: "center" },
  rankBadge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    marginRight: 12,
  },
  resultBody: { flex: 1 },
  sectionTitle: { marginLeft: 8 },
  flex1: { flex: 1 },
  iconLabel: { marginLeft: 4 },
  subCaption: { marginTop: 4 },
  partnerDate: { marginTop: 2 },
  emptyPartners: { marginBottom: 10 },
});
