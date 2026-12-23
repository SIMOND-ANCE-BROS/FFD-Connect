import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { SlidersHorizontal, Trophy } from "lucide-react-native";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Platform,
  StatusBar,
  TextInput,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { FluidSegmentedTab } from "../../../components/FluidSegmentedTab";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { ScreenLoader } from "../../../components/ScreenLoader";
import { useAppIsActive } from "../../../hooks/useAppIsActive";
import { useMotionEnabled } from "../../../hooks/useReducedMotion";
import { useIsOnline } from "../../../hooks/useIsOnline";
import { NotificationBell } from "../../../components/NotificationBell";
import { useTheme } from "../../../context/ThemeContext";
import { RootStackParamList } from "../../../navigation/types";
import { BackendService } from "../../../services/BackendService";
import { useAuthStore } from "../../../stores/auth.store";
import { announce } from "../../../utils/announce";
import { logger } from "../../../utils/logger";
import { SearchBar } from "../../../components/SearchBar";
import { FilterSheet } from "../../../components/FilterSheet";
import { useRestoreFocusOnClose } from "../../../utils/a11yFocus";
import { FilterChip } from "../../../components/FilterChip";
import { AddTrackModal, type EditableTrack } from "../components/AddTrackModal";
import {
  TrackCorrectionModal,
  type CorrectableTrack,
} from "../../track-corrections/components/TrackCorrectionModal";
import { DancesUnavailable } from "../../../components/DancesUnavailable";
import { useDanceGroups } from "../../../stores/danceCatalog.store";
import { dancesOf, tempoUnitOf } from "../../../utils/danceCatalog";
import {
  LibraryEmptyState,
  LibraryGridItem,
  LibraryTrackItem,
  TrackActionsSheet,
  type TrackSheetExtraAction,
} from "../components/library";
import { libraryStyles as styles } from "../components/library/library.styles";
import { TrackData } from "../context/PlayerContext";
import { useBlacklistTrack } from "../hooks/useBlacklistTrack";
import { useLibraryLogic } from "../hooks/useLibraryLogic";
import { withPendingDances, type DanceSection } from "../utils/librarySections";
import { queueFeedbackMessage, type QueueAddKind } from "../utils/queueOps";

type LibraryScreenProps = NativeStackScreenProps<RootStackParamList, "Library">;

export const LibraryScreen = ({ navigation }: LibraryScreenProps) => {
  const { theme: currentTheme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // Hauteur mesurée de l'en-tête épinglé (titre + recherche + onglets) pour
  // caler le paddingTop de la liste. Estimation initiale avant onLayout.
  const [headerH, setHeaderH] = useState(insets.top + 170);
  const { role, isGuest } = useAuthStore();
  // Actions follow every role of the account, whatever the active space —
  // « Blacklister le titre » (#561) included (#696): the server checks every
  // role of the account (RolesGuard), not the active one.
  const isAdmin = useAuthStore((s) => s.hasRole("ADMIN"));
  const blacklist = useBlacklistTrack();
  const [editTrack, setEditTrack] = useState<EditableTrack | null>(null);
  // Proposition de correction (non-admins) : piste ciblée + visibilité.
  const [reportTrack, setReportTrack] = useState<CorrectableTrack | null>(null);
  const [reportVisible, setReportVisible] = useState(false);
  const { state, actions } = useLibraryLogic({ navigation });

  const {
    isModalVisible,
    selectedSection,
    activeTab,
    sections,
    searchQuery,
    currentTrack,
    isPlaying,
    displayData,
    hasMore,
    isLoadingMore,
    isInitialLoading,
    allTracks,
  } = state;
  const isOnline = useIsOnline();

  const {
    setModalVisible,
    setActiveTab,
    setSearchQuery,
    handleTrackPress,
    handlePlayNext,
    handleAddToQueue,
    handleSectionPress,
    handleBackPress,
    loadMore,
  } = actions;

  // --- Filtres avancés (style de danse + plage MPM) ---
  const danceGroups = useDanceGroups();
  const [filterVisible, setFilterVisible] = useState(false);
  // Screen-reader focus goes back to the filter button when the sheet closes.
  const filterButtonRef = useRef<ViewInstance>(null);
  useRestoreFocusOnClose(filterVisible, filterButtonRef);
  const [styleFilter, setStyleFilter] = useState<Set<string>>(new Set());
  const [mpmMin, setMpmMin] = useState("");
  const [mpmMax, setMpmMax] = useState("");

  const activeFilterCount =
    styleFilter.size + (mpmMin ? 1 : 0) + (mpmMax ? 1 : 0);

  const toggleStyle = (dance: string) => {
    setStyleFilter((prev) => {
      const next = new Set(prev);
      if (next.has(dance)) next.delete(dance);
      else next.add(dance);
      return next;
    });
  };

  const resetFilters = () => {
    setStyleFilter(new Set());
    setMpmMin("");
    setMpmMax("");
  };

  const matchesFilter = useCallback(
    (track: TrackData): boolean => {
      if (
        styleFilter.size > 0 &&
        !(track.style && styleFilter.has(track.style))
      )
        return false;
      // Compared as shown on the row (MPM, or BPM outside sport dance).
      const bpm = track.baseBpm * tempoUnitOf(track.style, danceGroups).factor;
      const min = parseInt(mpmMin, 10);
      if (mpmMin && Number.isFinite(min) && bpm < min) return false;
      const max = parseInt(mpmMax, 10);
      if (mpmMax && Number.isFinite(max) && bpm > max) return false;
      return true;
    },
    [styleFilter, mpmMin, mpmMax, danceGroups],
  );

  const filteredDisplayData = useMemo(
    () =>
      activeFilterCount === 0 ? displayData : displayData.filter(matchesFilter),
    [displayData, matchesFilter, activeFilterCount],
  );
  const filteredSections = useMemo(() => {
    if (activeFilterCount === 0) {
      // Every dance has its tile from the start; the ones without any title
      // go once the whole library is there (#967).
      return isInitialLoading || isLoadingMore || hasMore
        ? withPendingDances(sections, dancesOf(danceGroups))
        : sections;
    }
    return sections
      .map((s) => ({ ...s, data: s.data.filter(matchesFilter) }))
      .filter((s) => s.data.length > 0);
  }, [
    sections,
    matchesFilter,
    activeFilterCount,
    isInitialLoading,
    isLoadingMore,
    hasMore,
    danceGroups,
  ]);

  // Long-press opens the track sheet: queue actions for everyone, plus an
  // extra action that depends on the role:
  //  • Admins edit the track's metadata (dance, MPM…). Fetches the full track
  //    (rawBpm, filename) before opening the edit modal.
  //  • Other signed-in users propose a correction (→ reviewed by an admin).
  //  • Guests have no account to propose with: no extra action.
  const extraAction: TrackSheetExtraAction | null = isAdmin
    ? "edit"
    : isGuest || role === "GUEST"
      ? null
      : "report";

  const openTrackExtraAction = useCallback(
    async (item: TrackData) => {
      if (!isAdmin) {
        if (isGuest || role === "GUEST") return;
        setReportTrack({
          id: item.id,
          title: item.title,
          artist: item.artist,
          style: item.style,
          bpm: item.baseBpm,
        });
        setReportVisible(true);
        return;
      }
      try {
        const track = await BackendService.getTrack(item.id);
        setEditTrack({
          id: track.id,
          title: track.title,
          artist: track.artist,
          bpm: track.bpm,
          rawBpm: track.rawBpm,
          style: track.style,
          filename: track.filename,
        });
        setModalVisible(true);
      } catch (error) {
        logger.warn("[Library] Failed to load track for edit", error);
      }
    },
    [isAdmin, isGuest, role, setModalVisible],
  );

  // --- Track sheet (long-press) + queue confirmation ---
  const [sheetTrack, setSheetTrack] = useState<TrackData | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  // iOS cannot present a modal while another is still sliding out: the
  // edit / correction modal opens once the sheet reports it is dismissed.
  const afterSheetDismiss = useRef<(() => void) | null>(null);
  const [queueNotice, setQueueNotice] = useState<string | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  const showQueueNotice = useCallback((message: string) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setQueueNotice(message);
    announce(message);
    noticeTimer.current = setTimeout(() => setQueueNotice(null), 2500);
  }, []);

  // Reader focus goes back to the long-pressed row once the sheet — and the
  // edit / correction modal it may open — is closed (#22). Every Library
  // modal but the filters comes from this sheet.
  const trackRows = useRef(new Map<string, ViewInstance | null>());
  const sheetRowRef = useRef<ViewInstance | null>(null);
  const registerTrackRow = useCallback(
    (id: string, node: ViewInstance | null) => {
      if (node) trackRows.current.set(id, node);
      else trackRows.current.delete(id);
    },
    [],
  );
  useRestoreFocusOnClose(
    sheetVisible || isModalVisible || reportVisible,
    sheetRowRef,
  );

  const handleTrackLongPress = useCallback((item: TrackData) => {
    sheetRowRef.current = trackRows.current.get(item.id) ?? null;
    setSheetTrack(item);
    setSheetVisible(true);
  }, []);

  const closeSheet = () => setSheetVisible(false);

  const handleSheetDismiss = () => {
    const action = afterSheetDismiss.current;
    afterSheetDismiss.current = null;
    action?.();
  };

  const runAfterSheet = (action: () => void) => {
    closeSheet();
    if (Platform.OS === "ios") {
      afterSheetDismiss.current = action;
      // Fallback in case onDismiss never fires (idempotent).
      setTimeout(handleSheetDismiss, 600);
    } else {
      action();
    }
  };

  const handleQueueAction = (track: TrackData, kind: QueueAddKind) => {
    // Same rule as a tap: offline, only downloaded copies can play (#416).
    if (!isOnline && !track.isDownloaded) {
      runAfterSheet(() =>
        Alert.alert(
          "Non disponible hors ligne",
          "Ajoutez ce titre aux favoris ❤️ pour qu'il soit téléchargé et écoutable sans connexion.",
        ),
      );
      return;
    }
    closeSheet();
    const add = kind === "next" ? handlePlayNext : handleAddToQueue;
    add(track)
      .then((result) =>
        showQueueNotice(queueFeedbackMessage(result, kind, track.title)),
      )
      .catch((error: unknown) => {
        logger.warn("[Library] Queue action failed", error);
        showQueueNotice(queueFeedbackMessage("failed", kind, track.title));
      });
  };

  const confirmBlacklist = (track: TrackData) => {
    runAfterSheet(() =>
      Alert.alert(
        "Blacklister le titre",
        `« ${track.title} » sera retiré de la bibliothèque pour tous les utilisateurs. Vous pourrez l'y remettre depuis le back-office.`,
        [
          { text: "Annuler", style: "cancel" },
          {
            text: "Blacklister",
            style: "destructive",
            onPress: () =>
              blacklist.mutate(track.id, {
                onSuccess: () =>
                  showQueueNotice(`« ${track.title} » a été blacklisté`),
                onError: (error: unknown) =>
                  Alert.alert(
                    "Blacklist impossible",
                    error instanceof Error
                      ? error.message
                      : "Une erreur est survenue",
                  ),
              }),
          },
        ],
      ),
    );
  };

  const bar1 = useRef(new Animated.Value(8)).current;
  const bar2 = useRef(new Animated.Value(12)).current;
  const bar3 = useRef(new Animated.Value(6)).current;
  const equalizerAnimation = useRef<Animated.CompositeAnimation | null>(null);

  // Equalizer Animation (Purely UI). Native driver (scaleY, see
  // LibraryTrackItem): a JS-driven loop re-laid out the bars every frame and,
  // with the phone locked during playback, kept the CPU above iOS's 80 %
  // background limit until the system killed the app (#539). Stopped outside
  // the foreground as well — nobody can see it there.
  const appActive = useAppIsActive();
  // Decorative loop: off when the OS "Reduce motion" or the in-app
  // "Animations" toggle says so — the bars then stay still (the playing row
  // keeps its accent colour).
  const motionEnabled = useMotionEnabled();
  useEffect(() => {
    equalizerAnimation.current?.stop();

    if (currentTrack && isPlaying && appActive && motionEnabled) {
      const bar1Loop = Animated.loop(
        Animated.sequence([
          Animated.timing(bar1, {
            toValue: 14,
            duration: 220,
            useNativeDriver: true,
          }),
          Animated.timing(bar1, {
            toValue: 8,
            duration: 220,
            useNativeDriver: true,
          }),
        ]),
      );
      const bar2Loop = Animated.loop(
        Animated.sequence([
          Animated.delay(70),
          Animated.timing(bar2, {
            toValue: 18,
            duration: 220,
            useNativeDriver: true,
          }),
          Animated.timing(bar2, {
            toValue: 12,
            duration: 220,
            useNativeDriver: true,
          }),
        ]),
      );
      const bar3Loop = Animated.loop(
        Animated.sequence([
          Animated.delay(140),
          Animated.timing(bar3, {
            toValue: 12,
            duration: 220,
            useNativeDriver: true,
          }),
          Animated.timing(bar3, {
            toValue: 6,
            duration: 220,
            useNativeDriver: true,
          }),
        ]),
      );

      equalizerAnimation.current = Animated.parallel(
        [bar1Loop, bar2Loop, bar3Loop],
        { stopTogether: false },
      );
      equalizerAnimation.current.start();
    } else {
      bar1.setValue(8);
      bar2.setValue(12);
      bar3.setValue(6);
    }

    return () => {
      equalizerAnimation.current?.stop();
    };
  }, [currentTrack, isPlaying, appActive, motionEnabled, bar1, bar2, bar3]);

  const renderTrackItem = useCallback(
    ({ item }: { item: TrackData }) => (
      <LibraryTrackItem
        item={item}
        currentTheme={currentTheme}
        isDark={isDark}
        isCurrent={currentTrack?.id === item.id}
        isPlaying={isPlaying}
        bar1={bar1}
        bar2={bar2}
        bar3={bar3}
        onPress={handleTrackPress}
        onLongPress={handleTrackLongPress}
        registerRow={registerTrackRow}
      />
    ),
    [
      currentTheme,
      isDark,
      currentTrack,
      isPlaying,
      handleTrackLongPress,
      registerTrackRow,
      bar1,
      bar2,
      bar3,
      handleTrackPress,
    ],
  );

  const renderGridItem = useCallback(
    ({ item }: { item: DanceSection }) => (
      <LibraryGridItem
        item={item}
        isLoading={isInitialLoading || isLoadingMore}
        currentTheme={currentTheme}
        isDark={isDark}
        onPress={handleSectionPress}
      />
    ),
    [currentTheme, isDark, handleSectionPress, isInitialLoading, isLoadingMore],
  );

  const isGridView = activeTab === "style" && !searchQuery && !selectedSection;

  const handleEndReached = () => {
    if (!isInitialLoading && hasMore && !isLoadingMore) {
      loadMore().catch(() => {});
    }
  };

  // Next-page spinner, under tracks already shown (never during the first
  // load: that one has the single ScreenLoader below).
  const renderListFooter = () => {
    if (isInitialLoading || !isLoadingMore) return null;
    // An empty list already shows the centered loader.
    if (!isGridView && filteredDisplayData.length === 0) return null;
    return (
      <View style={styles.loadingMore} testID="library-loading-more">
        <ActivityIndicator color={currentTheme.primary} />
      </View>
    );
  };

  // First load: one centered loader (same as Career / Competitions) instead
  // of a premature "Votre bibliothèque est vide".
  // Same while the rest loads: a dance opened before its titles arrived, or a
  // search, may still get results.
  const renderEmptyComponent = () =>
    isInitialLoading || isLoadingMore ? (
      <ScreenLoader testID="library-loading" />
    ) : (
      <LibraryEmptyState
        currentTheme={currentTheme}
        activeTab={activeTab}
        searchQuery={searchQuery}
        // Only when nothing at all is loaded (not a filter with no match).
        isOffline={!isOnline && allTracks.length === 0}
      />
    );

  const pinnedContent = (
    <>
      <SearchBar
        value={searchQuery}
        onChangeText={setSearchQuery}
        placeholder="Rechercher titre, artiste, danse ou MPM…"
        testID="library-search"
      />

      <View style={styles.tabsContainer}>
        <FluidSegmentedTab
          activeValue={activeTab}
          onChange={(val) => {
            logger.info(`[Library] Changed Filter: ${val}`);
            setActiveTab(val as "default" | "style" | "likes");
          }}
          options={[
            { label: "Tout", value: "default" },
            { label: "Danses", value: "style" },
            { label: "Favoris", value: "likes" },
          ]}
        />
      </View>
    </>
  );

  return (
    <SafeAreaView
      edges={["left", "right"]}
      style={[styles.container, { backgroundColor: currentTheme.background }]}
    >
      <StatusBar barStyle={currentTheme.statusBarStyle} />

      {isGridView ? (
        <FlatList
          key="grid"
          data={filteredSections}
          renderItem={renderGridItem}
          keyExtractor={(item) => item.title}
          numColumns={2}
          contentContainerStyle={[
            styles.gridListContent,
            { paddingTop: headerH },
          ]}
          columnWrapperStyle={
            filteredSections.length > 0 ? styles.columnWrapper : undefined
          }
          ListEmptyComponent={renderEmptyComponent}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.3}
          ListFooterComponent={renderListFooter}
          showsVerticalScrollIndicator={false}
        />
      ) : (
        <FlatList
          key="list"
          data={filteredDisplayData}
          renderItem={renderTrackItem}
          keyExtractor={(item) => item.id}
          numColumns={1}
          contentContainerStyle={[styles.trackList, { paddingTop: headerH }]}
          ListEmptyComponent={renderEmptyComponent}
          onEndReached={handleEndReached}
          onEndReachedThreshold={0.3}
          ListFooterComponent={renderListFooter}
          showsVerticalScrollIndicator={false}
        />
      )}

      {/* En-tête verre FIXE (titre + recherche + onglets épinglés) ;
          la liste défile dessous. */}
      <PinnedHeader
        theme={currentTheme}
        isDark={isDark}
        title={selectedSection ? selectedSection.title : "Musiques"}
        onHeightChange={setHeaderH}
        left={
          selectedSection ? <BackButton onPress={handleBackPress} /> : undefined
        }
        right={
          <View style={styles.headerActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={
                activeFilterCount > 0
                  ? `Filtres, ${activeFilterCount} actif${activeFilterCount > 1 ? "s" : ""}`
                  : "Filtres"
              }
              accessibilityHint="Filtrer par style de danse et cadence"
              testID="library-filter-button"
              ref={filterButtonRef}
              onPress={() => setFilterVisible(true)}
              style={[
                styles.headerActionButton,
                isDark
                  ? styles.headerActionButtonDark
                  : styles.headerActionButtonLight,
                {
                  borderColor:
                    activeFilterCount > 0
                      ? currentTheme.primary
                      : currentTheme.border,
                },
              ]}
            >
              <SlidersHorizontal
                color={
                  activeFilterCount > 0
                    ? currentTheme.primary
                    : currentTheme.text
                }
                size={20}
              />
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Mode compétition"
              accessibilityHint="Prépare l'enchaînement des danses d'une compétition"
              testID="library-performance-button"
              onPress={() => navigation.navigate("PerformanceSetup")}
              style={[
                styles.headerActionButton,
                isDark
                  ? styles.headerActionButtonDark
                  : styles.headerActionButtonLight,
                { borderColor: currentTheme.border },
              ]}
            >
              {/* Gold reads on the dark button only (1.4:1 on the light one). */}
              <Trophy
                color={
                  isDark ? currentTheme.colors.gold : currentTheme.warningText
                }
                size={22}
              />
            </TouchableOpacity>
            {!isGuest && (
              <NotificationBell
                theme={currentTheme}
                isDark={isDark}
                enabled={!isGuest}
                onPress={() => navigation.navigate("Notifications")}
              />
            )}
          </View>
        }
      >
        {pinnedContent}
      </PinnedHeader>

      {queueNotice !== null && (
        <View
          pointerEvents="none"
          style={[styles.queueNotice, { top: headerH + 8 }]}
        >
          <View
            testID="library-queue-notice"
            accessibilityLiveRegion="polite"
            style={[
              styles.queueNoticePill,
              { backgroundColor: currentTheme.text },
            ]}
          >
            <AppText
              variant="caption"
              weight="600"
              color={currentTheme.background}
              numberOfLines={2}
            >
              {queueNotice}
            </AppText>
          </View>
        </View>
      )}

      <TrackActionsSheet
        visible={sheetVisible}
        track={sheetTrack}
        currentTheme={currentTheme}
        extraAction={extraAction}
        onPlayNext={(track) => handleQueueAction(track, "next")}
        onAddToQueue={(track) => handleQueueAction(track, "end")}
        onExtraAction={(track) =>
          runAfterSheet(() => void openTrackExtraAction(track))
        }
        onBlacklist={isAdmin ? confirmBlacklist : undefined}
        onClose={closeSheet}
        onDismiss={handleSheetDismiss}
      />

      <AddTrackModal
        visible={isModalVisible}
        onClose={() => {
          setModalVisible(false);
          setEditTrack(null);
        }}
        editTrack={editTrack}
      />

      <TrackCorrectionModal
        visible={reportVisible}
        onClose={() => {
          setReportVisible(false);
          setReportTrack(null);
        }}
        track={reportTrack}
      />

      <FilterSheet
        visible={filterVisible}
        onClose={() => setFilterVisible(false)}
        onReset={resetFilters}
        title="Filtrer la bibliothèque"
        activeCount={activeFilterCount}
      >
        <AppText
          variant="button"
          color={currentTheme.textSecondary}
          style={styles.filterSectionLabel}
        >
          Style de danse
        </AppText>
        {/* Par discipline du référentiel (latines / standards). */}
        {danceGroups.length === 0 && <DancesUnavailable />}
        {danceGroups.map((group) => (
          <View key={group.code}>
            <AppText
              variant="caption"
              color={currentTheme.textSecondary}
              style={styles.filterGroupLabel}
            >
              {group.label}
            </AppText>
            <View style={styles.filterChips}>
              {group.dances.map(({ code, label: dance }) => (
                <FilterChip
                  key={code}
                  label={dance}
                  selected={styleFilter.has(dance)}
                  onPress={() => toggleStyle(dance)}
                  testID={`library-filter-style-${dance}`}
                />
              ))}
            </View>
          </View>
        ))}

        <AppText
          variant="button"
          color={currentTheme.textSecondary}
          style={styles.filterSectionLabel}
        >
          Cadence (MPM)
        </AppText>
        <View style={styles.filterMpmRow}>
          <TextInput
            style={[
              styles.filterMpmInput,
              {
                color: currentTheme.text,
                borderColor: currentTheme.border,
                backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "#F5F5F5",
              },
            ]}
            value={mpmMin}
            onChangeText={setMpmMin}
            keyboardType="numeric"
            placeholder="Min"
            placeholderTextColor={currentTheme.textSecondary}
            accessibilityLabel="MPM minimum"
            accessibilityHint="Cadence minimale à afficher"
            testID="library-filter-mpm-min"
          />
          <AppText variant="body" color={currentTheme.textSecondary}>
            –
          </AppText>
          <TextInput
            style={[
              styles.filterMpmInput,
              {
                color: currentTheme.text,
                borderColor: currentTheme.border,
                backgroundColor: isDark ? "rgba(255,255,255,0.05)" : "#F5F5F5",
              },
            ]}
            value={mpmMax}
            onChangeText={setMpmMax}
            keyboardType="numeric"
            placeholder="Max"
            placeholderTextColor={currentTheme.textSecondary}
            accessibilityLabel="MPM maximum"
            accessibilityHint="Cadence maximale à afficher"
            testID="library-filter-mpm-max"
          />
        </View>
      </FilterSheet>
    </SafeAreaView>
  );
};
