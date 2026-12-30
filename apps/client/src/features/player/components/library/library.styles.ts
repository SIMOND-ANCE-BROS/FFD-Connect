import { StyleSheet } from "react-native";

/** Tallest equalizer bar (px); the animated values are heights up to this. */
export const EQ_BAR_MAX_HEIGHT = 18;

export const libraryStyles = StyleSheet.create({
  // Screen layout
  container: {
    flex: 1,
  },
  header: {
    padding: 20,
    paddingBottom: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  headerActionButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
  },
  headerTitleSmall: {
    marginLeft: 10,
  },
  backButton: {
    flexDirection: "row",
    alignItems: "center",
  },

  // Search
  searchContainer: {
    paddingHorizontal: 20,
    marginBottom: 15,
  },
  searchBar: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 12,
    paddingHorizontal: 15,
    height: 45,
  },
  searchBarBorder: {
    borderWidth: 1,
    borderColor: "#EEEEEE",
  },
  searchIcon: {
    marginRight: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    paddingVertical: 0,
    height: "100%",
  },

  // Tabs
  tabsContainer: {
    paddingHorizontal: 20,
    marginBottom: 15,
  },

  // Track list
  trackList: {
    paddingBottom: 100,
  },
  loadingMore: {
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
  },

  // Queue confirmation (« Lire ensuite » / « Ajouter à la file »)
  queueNotice: {
    position: "absolute",
    left: 16,
    right: 16,
    alignItems: "center",
  },
  queueNoticePill: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    maxWidth: "100%",
  },

  // Grid list
  gridList: {
    paddingHorizontal: 15,
    paddingBottom: 100,
  },
  gridListContent: {
    paddingBottom: 100,
  },
  columnWrapper: {
    justifyContent: "space-between",
    marginBottom: 15,
    paddingHorizontal: 15,
  },

  // Track item
  trackItem: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    marginHorizontal: 20,
    marginBottom: 8,
    borderRadius: 12,
  },
  // Hors ligne sans copie locale : visible mais clairement non jouable (#416)
  trackItemUnavailable: {
    opacity: 0.35,
  },
  imageContainer: {
    width: 48,
    height: 48,
    borderRadius: 8,
    overflow: "hidden",
    marginRight: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  artwork: {
    width: "100%",
    height: "100%",
  },
  artworkPlaceholder: {
    justifyContent: "center",
    alignItems: "center",
  },
  artworkLetter: { marginBottom: 0 },
  trackInfo: {
    flex: 1,
    marginRight: 8,
  },
  trackTitle: {
    marginBottom: 2,
  },
  badgeRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  styleBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    marginTop: 4,
  },
  // DESIGN.md floor: never below 13pt (was 10).
  styleText: {
    fontSize: 13,
    textTransform: "uppercase",
  },
  rightActions: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
  },
  bpmBadge: {
    alignItems: "center",
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    minWidth: 44,
  },
  // Was 8pt: unreadable. 13pt is the DESIGN.md floor.
  bpmLabel: {
    fontSize: 13,
    textTransform: "uppercase",
  },

  // Playing indicator
  playingOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0,0,0,0.3)",
    justifyContent: "center",
    alignItems: "center",
  },
  playingIndicator: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 3,
  },
  // Fixed height, animated through scaleY from the bottom: a transform can run
  // on the native driver, a height cannot (#539).
  playingBar: {
    width: 4,
    height: EQ_BAR_MAX_HEIGHT,
    borderRadius: 2,
    transformOrigin: "bottom",
  },
  currentTrackHighlight: {
    borderLeftWidth: 3,
  },

  // Grid item
  gridItem: {
    width: "48%",
    borderRadius: 16,
    padding: 15,
    alignItems: "center",
  },
  gridItemBackground: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 10,
  },
  gridIcon: {
    fontFamily: "DMSans-Regular",
    fontSize: 28,
    fontWeight: "bold",
    color: "#000",
  },
  gridContent: {
    alignItems: "center",
  },

  // Empty state
  emptyContainer: {
    padding: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyIconWrapper: {
    marginBottom: 12,
  },
  emptyTitle: {
    marginBottom: 8,
  },

  // Dark/light variants
  imageContainerDark: {
    backgroundColor: "#1E293B",
  },
  imageContainerLight: {
    backgroundColor: "#F1F5F9",
  },
  styleBadgeDark: {
    backgroundColor: "#1E293B",
  },
  styleBadgeLight: {
    backgroundColor: "#F1F5F9",
  },
  bpmBadgeDark: {
    backgroundColor: "#1E293B",
  },
  bpmBadgeLight: {
    backgroundColor: "#F1F5F9",
  },
  gridItemDark: {
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  gridItemLight: {
    backgroundColor: "#FFFFFF",
  },
  headerActionButtonDark: {
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  headerActionButtonLight: {
    backgroundColor: "#F5F5F5",
  },
  searchBarDark: {
    backgroundColor: "rgba(255,255,255,0.05)",
  },
  searchBarLight: {
    backgroundColor: "#FFFFFF",
  },
  filterSectionLabel: {
    marginTop: 16,
    marginBottom: 10,
  },
  filterGroupLabel: {
    marginTop: 4,
    marginBottom: 8,
    opacity: 0.8,
  },
  filterChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginBottom: 4,
  },
  filterMpmRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  filterMpmInput: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    fontFamily: "DMSans-Regular",
    fontSize: 16,
  },
});
