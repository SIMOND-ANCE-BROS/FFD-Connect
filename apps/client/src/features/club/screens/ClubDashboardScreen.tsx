import {
  ChevronRight,
  ClipboardList,
  IdCard,
  Megaphone,
  LucideIcon,
  ReceiptEuro,
  Settings as SettingsIcon,
  Trophy,
  User,
  Users,
  UsersRound,
} from "lucide-react-native";
import React, { useRef } from "react";
import {
  Animated,
  Dimensions,
  StyleSheet,
  TouchableOpacity,
  View,
  type ViewInstance,
} from "react-native";
import { AppText } from "../../../components/AppText";
import {
  GlassHeader,
  GLASS_HEADER_HEIGHT,
} from "../../../components/GlassHeader";
import { NotificationBell } from "../../../components/NotificationBell";
import { AppTheme, useTheme } from "../../../context/ThemeContext";

import { NativeStackScreenProps } from "@react-navigation/native-stack";
import { useFocusEffect } from "@react-navigation/native";
import { RootStackParamList } from "../../../navigation/types";
// The short side: two columns upright, more when the phone is held sideways.
const { width, height } = Dimensions.get("window");
const CARD_WIDTH = (Math.min(width, height) - 60) / 2; // 2 columns with padding (20+20) + gap (16) -> safe 60 deduction

import { useSafeAreaInsets } from "react-native-safe-area-context";
import { joinA11yLabel } from "../../../utils/a11y";
import { useFocusOnChange } from "../../../utils/a11yFocus";
import { announce } from "../../../utils/announce";
import { createLogger } from "../../../utils/logger";
import { useAuthRepository } from "../../auth/context/AuthContext";
import { useClubCompetitions } from "../hooks/useClubCompetitions";
import {
  useClubActiveCouplesCount,
  useClubSoloTeamsCount,
} from "../hooks/useClubGroupCounts";
import { useClubMembersCount } from "../hooks/useClubMembersCount";
import { useClubPendingRegistrationsCount } from "../hooks/useClubPendingRegistrationsCount";
import { ClubService } from "../services/ClubService";
import { countActiveClubCompetitions } from "../utils/clubCompetitionStatus";
// Side-effect : configure le client OpenAPI généré (baseUrl + auth + refresh).
import "../../../api/client";
import { clubRefundsDueControllerList } from "../../../api/generated/sdk.gen";
import type { ClubRegistrationMode } from "../services/ClubService";
import {
  DEFAULT_CLUB_DASHBOARD_WIDGETS,
  type ClubDashboardWidgetId,
} from "../types";
import DraggableFlatList, {
  type RenderItemParams as DraggableRenderItemParams,
} from "react-native-draggable-flatlist";
import { AppText as DraggableLabel } from "../../../components/AppText";
import { useHasCapability } from "../../../stores/capability.store";

const logger = createLogger("ClubDashboardScreen");

/** The gear toggle is ~30×26pt: extend its touch area to 44pt. */
const GEAR_HIT_SLOP = { top: 9, bottom: 9, left: 7, right: 7 };
/** "Affiché / Caché" pill (~24pt high). */
const BADGE_HIT_SLOP = { top: 10, bottom: 10, left: 4, right: 4 };

// ... (existing imports)

interface StatCardProps {
  icon: LucideIcon;
  label: string;
  value: number | string;
  color: string;
  onPress?: () => void;
  theme: AppTheme;
  testID?: string;
  iconSize?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

const StatCard = ({
  icon: Icon,
  label,
  value,
  color,
  onPress,
  theme,
  testID,
  iconSize,
  accessibilityLabel,
  accessibilityHint,
}: StatCardProps) => (
  <TouchableOpacity
    accessible
    accessibilityRole="button"
    accessibilityLabel={
      accessibilityLabel ??
      // "-" is a visual placeholder (no figure for this widget yet).
      joinA11yLabel([label, value === "-" ? null : value])
    }
    accessibilityHint={accessibilityHint}
    testID={testID}
    style={[styles.statCard, { backgroundColor: theme.surface }]}
    onPress={onPress}
    activeOpacity={0.7}
  >
    <View style={[styles.iconContainer, { backgroundColor: `${color}20` }]}>
      <Icon size={iconSize ?? 24} color={color} />
    </View>
    <AppText variant="h2" style={[styles.statValue, { color: theme.text }]}>
      {value}
    </AppText>
    <AppText
      variant="caption"
      style={[styles.statLabel, { color: theme.textSecondary }]}
    >
      {label}
    </AppText>
  </TouchableOpacity>
);

interface MenuRowProps {
  icon: LucideIcon;
  label: string;
  subtitle?: string;
  color: string;
  onPress: () => void;
  theme: AppTheme;
  testID?: string;
  iconSize?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

const MenuRow = ({
  icon: Icon,
  label,
  subtitle,
  color,
  onPress,
  theme,
  testID,
  iconSize,
  accessibilityLabel,
  accessibilityHint,
}: MenuRowProps) => (
  <TouchableOpacity
    accessible
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? joinA11yLabel([label, subtitle])}
    accessibilityHint={accessibilityHint}
    testID={testID}
    style={[styles.menuRow, { backgroundColor: theme.surface }]}
    onPress={onPress}
  >
    <View style={styles.menuLeft}>
      <View style={[styles.menuIconBox, { backgroundColor: `${color}20` }]}>
        <Icon size={iconSize ?? 20} color={color} />
      </View>
      <View>
        <AppText
          variant="body"
          style={[styles.menuLabel, { color: theme.text }]}
        >
          {label}
        </AppText>
        {subtitle && (
          <AppText variant="caption" style={{ color: theme.textSecondary }}>
            {subtitle}
          </AppText>
        )}
      </View>
    </View>
    <ChevronRight size={20} color={theme.textSecondary} />
  </TouchableOpacity>
);

type ClubDashboardProps = NativeStackScreenProps<
  RootStackParamList,
  "ClubDashboard"
>;

export const ClubDashboardScreen = ({ navigation }: ClubDashboardProps) => {
  const auth = useAuthRepository();
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollY = useRef(new Animated.Value(0)).current;
  // Neutral title until the session config gives the club's real name.
  const [clubName, setClubName] = React.useState("Mon club");

  // The club's real competitions (#441), shared with « Mes compétitions »
  // (same query, reloaded on refocus). No figure while it is unknown.
  const clubCompetitions = useClubCompetitions();
  const activeCompetitions: number | "-" = clubCompetitions.data
    ? countActiveClubCompetitions(clubCompetitions.data)
    : "-";

  // The club's real member count (#946), reloaded on refocus. No figure
  // while it is unknown (loading or failure).
  const membersCount = useClubMembersCount();
  const members: number | "-" = membersCount.data ?? "-";

  const [widgets, setWidgets] = React.useState<
    { id: ClubDashboardWidgetId; visible: boolean }[]
  >([
    { id: "members", visible: true },
    { id: "competitions", visible: true },
    { id: "couples", visible: true },
    { id: "soloTeams", visible: true },
    { id: "registrations", visible: true },
  ]);

  const [registrationMode, setRegistrationMode] =
    React.useState<ClubRegistrationMode | null>(null);

  // Couples and teams only for clubs whose disciplines use them (#1026).
  const hasCouples = useHasCapability("COUPLE");
  const hasTeams = useHasCapability("TEAM");
  const couplesCount = useClubActiveCouplesCount(hasCouples).data ?? "-";
  const soloTeamsCount = useClubSoloTeamsCount(hasTeams).data ?? "-";
  const isWidgetAvailable = (id: ClubDashboardWidgetId) =>
    id === "couples" ? hasCouples : id === "soloTeams" ? hasTeams : true;

  // Registrations awaiting the club's validation (#944), loaded only when the
  // club's mode has a validation step. No figure while it is unknown.
  const hasPendingStep = registrationMode === "CLUB_AND_MEMBERS_PENDING";
  const pendingRegistrationsQuery =
    useClubPendingRegistrationsCount(hasPendingStep);
  const pendingRegistrations: number | null =
    pendingRegistrationsQuery.data ?? null;

  // Remboursements HelloAsso dus par le club (#516) ; null = inconnu.
  const [refundsDue, setRefundsDue] = React.useState<number | null>(null);

  const [isEditing, setIsEditing] = React.useState<boolean>(false);

  // Entering / leaving the edit mode swaps the whole screen: give the reader
  // focus back on the toggle (it now says what pressing it again does).
  const editToggleRef = React.useRef<ViewInstance>(null);
  useFocusOnChange(isEditing, editToggleRef);

  const persistWidgets = React.useCallback(
    async (next: { id: ClubDashboardWidgetId; visible: boolean }[]) => {
      try {
        await auth.setClubDashboardConfig(JSON.stringify(next));
      } catch (error) {
        logger.error("Failed to save club dashboard widgets config", error);
      }
    },
    [auth],
  );

  const loadDashboardData = React.useCallback(async () => {
    // 1. Club Info
    const config = await auth.getAuthConfig();
    if (config.clubName) {
      setClubName(config.clubName);
    }

    // 2. Registration mode (to show/hide pending registrations entry points)
    try {
      const { registrationMode: fetchedRegistrationMode } =
        await ClubService.getMyClubRegistrationMode();
      setRegistrationMode(fetchedRegistrationMode ?? "MEMBERS_AUTO_CONFIRM");
    } catch (error) {
      logger.error("Failed to load club registration mode", error);
      setRegistrationMode(null);
    }

    // 4. Refunds owed by the club (#516): the total only (one-row page).
    try {
      const { data } = await clubRefundsDueControllerList({
        query: { take: 1 },
      });
      setRefundsDue(data ? data.meta.total : null);
    } catch (error) {
      logger.error("Failed to load club refunds due", error);
      setRefundsDue(null);
    }

    // 5. Dashboard widgets configuration (per user)
    try {
      const raw = await auth.getClubDashboardConfig();
      if (raw) {
        const parsed = JSON.parse(raw) as {
          id: ClubDashboardWidgetId;
          visible: boolean;
        }[];
        const validIds = new Set<ClubDashboardWidgetId>(
          DEFAULT_CLUB_DASHBOARD_WIDGETS.map((w) => w.id),
        );
        const sanitized = parsed.filter((p) => validIds.has(p.id));
        if (sanitized.length > 0) {
          setWidgets(sanitized);
        }
      }
    } catch (error) {
      logger.error("Failed to load club dashboard widgets config", error);
    }
  }, [auth]);

  useFocusEffect(
    React.useCallback(() => {
      loadDashboardData().catch(() => {});
    }, [loadDashboardData]),
  );

  const handleWidgetsReorder = React.useCallback(
    (next: { id: ClubDashboardWidgetId; visible: boolean }[]) => {
      setWidgets(next);
      persistWidgets(next).catch(() => {});
    },
    [persistWidgets],
  );

  // Screen-reader alternative to drag-and-drop (WCAG 2.5.7): move a widget
  // one step up / down through the rotor / TalkBack actions menu.
  const moveWidget = React.useCallback(
    (id: ClubDashboardWidgetId, delta: -1 | 1, label: string) => {
      const from = widgets.findIndex((w) => w.id === id);
      const to = from + delta;
      if (from < 0 || to < 0 || to >= widgets.length) return;
      const next = [...widgets];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      handleWidgetsReorder(next);
      announce(`${label} déplacé en position ${to + 1} sur ${next.length}`);
    },
    [widgets, handleWidgetsReorder],
  );

  const toggleWidget = React.useCallback(
    (id: ClubDashboardWidgetId) => {
      const next = widgets.map((w) =>
        w.id === id ? { ...w, visible: !w.visible } : w,
      );
      setWidgets(next);
      persistWidgets(next).catch(() => {});
    },
    [widgets, persistWidgets],
  );

  const navigateTo = (screen: keyof RootStackParamList) => {
    // Type-safe navigation - TypeScript correctly infers the screen type
    // Each screen in RootStackParamList has its params type defined
    navigation.navigate(screen as never);
  };

  if (isEditing) {
    return (
      <View style={[styles.container, { backgroundColor: theme.background }]}>
        <GlassHeader
          theme={theme}
          isDark={isDark}
          title={clubName}
          scrollY={scrollY}
          right={
            <NotificationBell
              theme={theme}
              isDark={isDark}
              onPress={() => navigation.navigate("Notifications")}
            />
          }
        />

        <View
          style={[
            styles.content,
            { paddingTop: insets.top + GLASS_HEADER_HEIGHT + 8 },
          ]}
        >
          <View style={styles.sectionHeaderRow}>
            <AppText
              variant="h3"
              style={[styles.sectionTitle, { color: theme.text }]}
              accessibilityRole="header"
            >
              Aperçu (édition)
            </AppText>
            <TouchableOpacity
              ref={editToggleRef}
              hitSlop={GEAR_HIT_SLOP}
              accessible
              accessibilityRole="button"
              onPress={() => setIsEditing(false)}
              accessibilityLabel="Terminer la personnalisation"
              accessibilityHint="Quitte le mode édition du tableau de bord"
              style={[
                styles.gearButton,
                {
                  borderColor: theme.primary,
                  backgroundColor: `${theme.primary}15`,
                },
              ]}
              testID="club-dashboard-edit-widgets-button"
            >
              <SettingsIcon size={18} color={theme.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.editContainer}>
            <DraggableFlatList
              data={widgets}
              keyExtractor={(item) => item.id}
              onDragEnd={({ data }) => handleWidgetsReorder(data)}
              renderItem={({
                item,
                drag,
                isActive,
              }: DraggableRenderItemParams<{
                id: ClubDashboardWidgetId;
                visible: boolean;
              }>) => {
                const def = DEFAULT_CLUB_DASHBOARD_WIDGETS.find(
                  (d) => d.id === item.id,
                );
                if (!def || !isWidgetAvailable(def.id)) return null;

                const disabledByMode =
                  def.id === "registrations" &&
                  registrationMode !== "CLUB_AND_MEMBERS_PENDING";
                const visibilityBadgeStyle = {
                  borderColor: theme.border,
                  backgroundColor: item.visible
                    ? `${theme.primary}15`
                    : theme.background,
                  opacity: disabledByMode ? 0.4 : 1,
                };

                const index = widgets.findIndex((w) => w.id === item.id);
                const actions = [
                  ...(index > 0 ? [{ name: "moveUp", label: "Monter" }] : []),
                  ...(index < widgets.length - 1
                    ? [{ name: "moveDown", label: "Descendre" }]
                    : []),
                  ...(disabledByMode
                    ? []
                    : [
                        {
                          name: "toggle",
                          label: item.visible ? "Masquer" : "Afficher",
                        },
                      ]),
                ];

                return (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={joinA11yLabel([
                      def.label,
                      item.visible ? "affiché" : "caché",
                      `position ${index + 1} sur ${widgets.length}`,
                    ])}
                    accessibilityHint="Appui long pour déplacer le widget. Actions disponibles : monter, descendre, afficher ou masquer"
                    accessibilityActions={actions}
                    onAccessibilityAction={(event) => {
                      const name = event.nativeEvent.actionName;
                      if (name === "moveUp") moveWidget(item.id, -1, def.label);
                      else if (name === "moveDown")
                        moveWidget(item.id, 1, def.label);
                      else if (name === "toggle") toggleWidget(item.id);
                    }}
                    onLongPress={drag}
                    disabled={isActive}
                    style={[
                      styles.editItem,
                      {
                        backgroundColor: theme.surface,
                        borderColor: isActive ? theme.primary : theme.border,
                      },
                    ]}
                  >
                    <View style={styles.editItemLeft}>
                      <View
                        style={[
                          styles.menuIconBox,
                          { backgroundColor: `${def.color}20` },
                        ]}
                      >
                        <def.icon
                          size={def.id === "soloTeams" ? 22 : 20}
                          color={def.color}
                        />
                      </View>
                      <DraggableLabel
                        variant="body"
                        style={{ color: theme.text }}
                      >
                        {def.label}
                      </DraggableLabel>
                    </View>
                    <TouchableOpacity
                      accessible
                      accessibilityRole="button"
                      accessibilityLabel={
                        item.visible
                          ? `Masquer ${def.label}`
                          : `Afficher ${def.label}`
                      }
                      accessibilityHint={
                        item.visible
                          ? `Masque le widget ${def.label} du tableau de bord`
                          : `Affiche le widget ${def.label} sur le tableau de bord`
                      }
                      accessibilityState={{ disabled: disabledByMode }}
                      hitSlop={BADGE_HIT_SLOP}
                      onPress={() => toggleWidget(item.id)}
                      disabled={disabledByMode}
                      style={[styles.visibilityBadge, visibilityBadgeStyle]}
                    >
                      <DraggableLabel
                        variant="caption"
                        style={{
                          color: item.visible
                            ? theme.primaryText
                            : theme.textSecondary,
                        }}
                      >
                        {item.visible ? "Affiché" : "Caché"}
                      </DraggableLabel>
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              }}
            />
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <GlassHeader
        theme={theme}
        isDark={isDark}
        title={clubName}
        scrollY={scrollY}
        right={
          <NotificationBell
            theme={theme}
            isDark={isDark}
            onPress={() => navigation.navigate("Notifications")}
          />
        }
      />

      <Animated.ScrollView
        contentContainerStyle={[
          styles.content,
          {
            paddingTop: insets.top + GLASS_HEADER_HEIGHT + 8,
            paddingBottom: insets.bottom + 120,
          },
        ]}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true },
        )}
      >
        {/* Stats Grid */}
        <View style={styles.sectionHeaderRow}>
          <AppText
            variant="h3"
            style={[styles.sectionTitle, { color: theme.text }]}
            accessibilityRole="header"
          >
            Aperçu
          </AppText>
          <TouchableOpacity
            ref={editToggleRef}
            hitSlop={GEAR_HIT_SLOP}
            accessible
            accessibilityRole="button"
            onPress={() => setIsEditing((prev) => !prev)}
            accessibilityLabel="Personnaliser le tableau de bord"
            accessibilityHint="Active le mode édition des widgets"
            style={[styles.gearButton, styles.gearButtonInactive]}
            testID="club-dashboard-edit-widgets-button"
          >
            <SettingsIcon size={18} color={theme.textSecondary} />
          </TouchableOpacity>
        </View>
        <View style={styles.grid}>
          {widgets
            .filter((w) => w.visible)

            .map((w) => {
              const def = DEFAULT_CLUB_DASHBOARD_WIDGETS.find(
                (d) => d.id === w.id,
              );
              if (!def || !isWidgetAvailable(def.id)) return null;

              if (
                def.id === "registrations" &&
                registrationMode !== "CLUB_AND_MEMBERS_PENDING"
              ) {
                return null;
              }

              const onPress =
                def.id === "members"
                  ? () => navigateTo("ClubMembers")
                  : def.id === "competitions"
                    ? () => navigateTo("ClubCompetitions")
                    : def.id === "registrations"
                      ? () => navigateTo("ClubRegistrations")
                      : def.id === "couples"
                        ? () => navigateTo("ClubCouples")
                        : () => navigateTo("ClubSoloTeams");

              const value =
                def.id === "members"
                  ? members
                  : def.id === "competitions"
                    ? activeCompetitions
                    : def.id === "registrations"
                      ? (pendingRegistrations ?? "-")
                      : def.id === "couples"
                        ? couplesCount
                        : soloTeamsCount;

              const testIDMap: Partial<Record<ClubDashboardWidgetId, string>> =
                {
                  members: "club-dashboard-members-card",
                  competitions: "club-dashboard-competitions-card",
                  registrations: "club-dashboard-registrations-card",
                  couples: "club-dashboard-couples-card",
                  soloTeams: "club-dashboard-solo-teams-card",
                };

              const hintMap: Record<ClubDashboardWidgetId, string> = {
                members: "Ouvre la liste des membres du club",
                competitions: "Ouvre la liste des compétitions",
                registrations: "Ouvre les inscriptions en attente",
                couples: "Ouvre la gestion des couples",
                soloTeams: "Ouvre la gestion des équipes solo",
              };

              return (
                <StatCard
                  key={def.id}
                  icon={def.icon}
                  label={def.label}
                  value={value}
                  color={def.color}
                  onPress={onPress}
                  testID={testIDMap[def.id]}
                  theme={theme}
                  iconSize={def.id === "soloTeams" ? 30 : undefined}
                  accessibilityHint={hintMap[def.id]}
                />
              );
            })}
        </View>

        {/* Quick Actions */}
        <AppText
          variant="h3"
          style={[styles.sectionTitleWithMargin, { color: theme.text }]}
          accessibilityRole="header"
        >
          Gestion
        </AppText>

        <MenuRow
          icon={Trophy}
          label="Événements"
          subtitle="Gérer les événements et résultats"
          color="#2196F3"
          onPress={() => navigateTo("ClubCompetitions")}
          testID="club-dashboard-competitions-row"
          theme={theme}
          accessibilityHint="Ouvre la gestion des compétitions"
        />

        <MenuRow
          icon={User}
          label="Gestion des membres"
          subtitle="Ajouter, modifier, supprimer"
          color="#4CAF50"
          onPress={() => navigateTo("ClubMembers")}
          testID="club-dashboard-members-row"
          theme={theme}
          accessibilityHint="Ouvre la gestion des membres"
        />

        <MenuRow
          icon={IdCard}
          label="Adhésions"
          subtitle="Adhésion annuelle au club et règlements"
          color="#00897B"
          onPress={() => navigateTo("ClubMemberships")}
          testID="club-dashboard-memberships-row"
          theme={theme}
          accessibilityHint="Ouvre les adhésions de la saison"
        />

        <MenuRow
          icon={Megaphone}
          label="Annonces"
          subtitle="Écrire à tous les membres du club"
          color="#5E35B1"
          onPress={() => navigateTo("ClubAnnouncements")}
          testID="club-dashboard-announcements-row"
          theme={theme}
          accessibilityHint="Ouvre les annonces du club"
        />

        {hasCouples && (
          <MenuRow
            icon={Users}
            label="Couples"
            subtitle="Créer et gérer les partenariats"
            color="#E91E63"
            onPress={() => navigateTo("ClubCouples")}
            testID="club-dashboard-couples-row"
            theme={theme}
            accessibilityHint="Ouvre la gestion des couples"
          />
        )}

        {hasTeams && (
          <MenuRow
            icon={UsersRound}
            label="Solo Teams"
            subtitle="Équipes de danse en ligne"
            color="#9C27B0"
            onPress={() => navigateTo("ClubSoloTeams")}
            testID="club-dashboard-soloteams-row"
            theme={theme}
            iconSize={24}
            accessibilityHint="Ouvre la gestion des équipes solo"
          />
        )}

        <MenuRow
          icon={ReceiptEuro}
          label="Remboursements"
          subtitle={
            refundsDue === null || refundsDue === 0
              ? "Paiements HelloAsso à rembourser"
              : refundsDue === 1
                ? "1 remboursement à effectuer"
                : `${refundsDue} remboursements à effectuer`
          }
          color="#F44336"
          onPress={() => navigateTo("ClubRefundsDue")}
          testID="club-dashboard-refunds-row"
          theme={theme}
          accessibilityHint="Ouvre la liste des paiements HelloAsso à rembourser"
        />

        {hasPendingStep && (
          <MenuRow
            icon={ClipboardList}
            label="Inscriptions en attente"
            subtitle={
              pendingRegistrations === null
                ? "Demandes de vos licenciés à valider"
                : pendingRegistrations === 0
                  ? "Aucune demande"
                  : pendingRegistrations === 1
                    ? "1 demande à valider"
                    : `${pendingRegistrations} demandes à valider`
            }
            color="#FF9800"
            onPress={() => navigateTo("ClubRegistrations")}
            testID="club-dashboard-registrations-row"
            theme={theme}
            accessibilityHint="Ouvre les inscriptions en attente de validation"
          />
        )}
      </Animated.ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 20,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 16,
  },
  statCard: {
    width: CARD_WIDTH,
    padding: 16,
    borderRadius: 16,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 8,
  },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    borderRadius: 16,
    marginBottom: 12,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  menuLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
  },
  menuIconBox: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  statValue: {
    marginTop: 12,
  },
  statLabel: {
    marginTop: 4,
  },
  menuLabel: {
    fontWeight: "600",
  },
  sectionTitle: {
    marginBottom: 0,
  },
  sectionTitleWithMargin: {
    marginTop: 24,
    marginBottom: 16,
  },
  gearButton: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 999,
  },
  editContainer: {
    borderRadius: 16,
    overflow: "hidden",
  },
  editItem: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  editItemLeft: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  visibilityBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  gearButtonInactive: {
    borderColor: "transparent",
    backgroundColor: "transparent",
  },
});
