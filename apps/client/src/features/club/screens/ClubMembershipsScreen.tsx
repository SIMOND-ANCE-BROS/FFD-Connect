import { useNavigation } from "@react-navigation/native";
import { FlashList } from "@shopify/flash-list";
import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { BackButton } from "../../../components/BackButton";
import { FilterChip } from "../../../components/FilterChip";
import { PinnedHeader } from "../../../components/PinnedHeader";
import { ERROR_MESSAGES } from "../../../constants/errorMessages";
import { useTheme } from "../../../context/ThemeContext";
import type {
  MembershipFollowUp,
  MembershipFollowUpRowDto,
  MembershipPlanDto,
} from "../../../services/api/club-membership-api";
import { uuidV4 } from "../../../services/analytics/usageRecorder";
import { joinA11yLabel } from "../../../utils/a11y";
import { announce } from "../../../utils/announce";
import {
  currentSeason,
  formatPrice,
  paymentMethodLabel,
  seasonLabel,
} from "../../../utils/clubMembership";
import { MembershipCampaignCard } from "../components/memberships/MembershipCampaignCard";
import {
  MembershipPlanModal,
  type PlanValues,
} from "../components/memberships/MembershipPlanModal";
import { RecordMembershipModal } from "../components/memberships/RecordMembershipModal";
import { useClubMemberships } from "../hooks/useClubMemberships";

const showError = (e: unknown) =>
  Alert.alert(
    "Erreur",
    e instanceof Error && e.message
      ? e.message
      : ERROR_MESSAGES.OPERATION_FAILED,
  );

type Editing =
  | { kind: "plan"; plan: MembershipPlanDto | null }
  | { kind: "member"; member: MembershipFollowUpRowDto };

/**
 * Season memberships of the club (#647): its plans, whether members can join,
 * and who has paid, still has to, or has not renewed.
 */
export const ClubMembershipsScreen = () => {
  const { theme, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const [headerH, setHeaderH] = useState(insets.top + 80);
  const [firstSeason] = useState(() => currentSeason());
  const [season, setSeason] = useState(firstSeason);
  const [followUp, setFollowUp] = useState<MembershipFollowUp | undefined>();
  const [editing, setEditing] = useState<Editing | null>(null);
  const {
    campaign: campaignQuery,
    members: membersQuery,
    refresh,
    saveCampaign,
    isSaving,
    recordForMember,
    removeForMember,
    remindNotRenewed,
    isReminding,
  } = useClubMemberships(season, followUp);

  const campaign = campaignQuery.data;
  const counts = membersQuery.data?.pages[0]?.counts;
  const rows = membersQuery.data?.pages.flatMap((page) => page.data) ?? [];
  const hasError = campaignQuery.isError || membersQuery.isError;
  const close = () => setEditing(null);

  const savePlans = (
    plans: (PlanValues & { id?: string })[],
    isOpen: boolean,
  ) => saveCampaign({ isOpen, plans });

  /** The stored plans, as the server expects them back. */
  const storedPlans = (campaign?.plans ?? []).map(
    ({ description, ...plan }) => ({
      ...plan,
      description: description ?? undefined,
    }),
  );

  const savePlan = async (
    plan: MembershipPlanDto | null,
    values: PlanValues,
  ) => {
    await savePlans(
      plan
        ? storedPlans.map((p) =>
            p.id === plan.id ? { id: p.id, ...values } : p,
          )
        : [...storedPlans, values],
      campaign?.isOpen ?? false,
    );
    announce(`Tarif ${values.label} enregistré`);
  };

  const confirmRemovePlan = (plan: MembershipPlanDto) => {
    const plans = storedPlans.filter((p) => p.id !== plan.id);
    const closes = campaign?.isOpen === true && plans.length === 0;
    Alert.alert(
      "Retirer le tarif ?",
      closes
        ? "C'est votre dernier tarif : les adhésions seront fermées. Celles déjà prises sont conservées."
        : "Vos membres ne pourront plus le choisir. Les adhésions déjà prises sont conservées.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Retirer",
          style: "destructive",
          onPress: () => {
            savePlans(plans, !closes && campaign?.isOpen === true)
              .then(() => {
                close();
                announce("Tarif retiré");
              })
              .catch(showError);
          },
        },
      ],
    );
  };

  const toggleOpen = () => {
    if (!campaign) return;
    const isOpen = !campaign.isOpen;
    savePlans(storedPlans, isOpen)
      .then(() => announce(isOpen ? "Adhésions ouvertes" : "Adhésions fermées"))
      .catch(showError);
  };

  const confirmRemoveMembership = (member: MembershipFollowUpRowDto) => {
    Alert.alert(
      "Retirer l'adhésion ?",
      `${member.firstName} ${member.lastName} repassera en « non renouvelé ».`,
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Retirer",
          style: "destructive",
          onPress: () => {
            removeForMember(member.id)
              .then(() => {
                close();
                announce("Adhésion retirée");
              })
              .catch(showError);
          },
        },
      ],
    );
  };

  const notRenewed = counts?.notRenewed ?? 0;

  const confirmReminder = () => {
    // One id per confirmation: a repeated tap is refused by the server.
    const id = uuidV4(Math.random);
    Alert.alert(
      "Relancer vos membres ?",
      "Les membres sans adhésion pour cette saison recevront une notification au nom de votre club. Une seule relance par semaine.",
      [
        { text: "Annuler", style: "cancel" },
        {
          text: "Relancer",
          onPress: () => {
            remindNotRenewed(id)
              .then(({ recipientCount }) => {
                Alert.alert(
                  "Relance envoyée",
                  recipientCount > 1
                    ? `${recipientCount} membres l'ont reçue.`
                    : "1 membre l'a reçue.",
                );
              })
              .catch(showError);
          },
        },
      ],
    );
  };

  const filters: {
    value: MembershipFollowUp | undefined;
    label: string;
    count: number | undefined;
  }[] = [
    { value: undefined, label: "Tous", count: counts?.members },
    { value: "PAID", label: "Réglés", count: counts?.paid },
    {
      value: "PENDING_PAYMENT",
      label: "En attente",
      count: counts?.pendingPayment,
    },
    {
      value: "NOT_RENEWED",
      label: "Non renouvelés",
      count: counts?.notRenewed,
    },
  ];

  const renderMember = ({ item }: { item: MembershipFollowUpRowDto }) => {
    const { membership } = item;
    const name = `${item.firstName} ${item.lastName}`.trim();
    const state = !membership
      ? { text: "Non renouvelé", color: theme.textSecondary }
      : membership.status === "PAID"
        ? { text: "Réglé", color: theme.successText }
        : { text: "En attente", color: theme.warningText };
    const detail = membership
      ? `${membership.planLabel} · ${formatPrice(membership.amountCents)} · ${paymentMethodLabel(membership.paymentMethod)}`
      : null;
    return (
      <TouchableOpacity
        style={[styles.member, { backgroundColor: theme.surface }]}
        onPress={() => setEditing({ kind: "member", member: item })}
        accessibilityRole="button"
        accessibilityLabel={joinA11yLabel([name, state.text, detail])}
        accessibilityHint="Enregistre ou modifie son adhésion"
        testID={`membership-member-${item.id}`}
      >
        <View style={styles.flex1}>
          <AppText variant="body" style={{ color: theme.text }}>
            {name}
          </AppText>
          {detail && (
            <AppText variant="caption" style={{ color: theme.textSecondary }}>
              {detail}
            </AppText>
          )}
        </View>
        <AppText variant="caption" weight="bold" color={state.color}>
          {state.text}
        </AppText>
      </TouchableOpacity>
    );
  };

  const isLoading = campaignQuery.isLoading || membersQuery.isLoading;

  return (
    <View style={[styles.flex1, { backgroundColor: theme.background }]}>
      <FlashList
        data={rows}
        renderItem={renderMember}
        keyExtractor={(item) => item.id}
        onEndReached={() => {
          if (membersQuery.hasNextPage && !membersQuery.isFetchingNextPage) {
            membersQuery.fetchNextPage().catch(() => {});
          }
        }}
        onEndReachedThreshold={0.5}
        contentContainerStyle={[
          styles.content,
          { paddingTop: headerH, paddingBottom: insets.bottom + 20 },
        ]}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.chips}>
              {[firstSeason, firstSeason + 1].map((s) => (
                <FilterChip
                  key={s}
                  label={`Saison ${seasonLabel(s)}`}
                  selected={s === season}
                  onPress={() => setSeason(s)}
                  testID={`membership-season-${s}`}
                />
              ))}
            </View>
            {campaign && (
              <MembershipCampaignCard
                theme={theme}
                campaign={campaign}
                busy={isSaving}
                onEditPlan={(plan) => setEditing({ kind: "plan", plan })}
                onToggleOpen={toggleOpen}
              />
            )}
            <AppText
              variant="h3"
              accessibilityRole="header"
              style={[styles.followUpTitle, { color: theme.text }]}
            >
              Suivi des membres
            </AppText>
            <View style={styles.chips}>
              {filters.map(({ value, label, count }) => (
                <FilterChip
                  key={label}
                  label={count === undefined ? label : `${label} (${count})`}
                  selected={value === followUp}
                  onPress={() => setFollowUp(value)}
                  testID={`membership-filter-${value ?? "ALL"}`}
                />
              ))}
            </View>
            {campaign?.isOpen && notRenewed > 0 && (
              <AppButton
                variant="outline"
                size="compact"
                title="Relancer les non renouvelés"
                loading={isReminding}
                disabled={isReminding}
                onPress={confirmReminder}
                testID="membership-remind"
                accessibilityHint="Demande confirmation avant l'envoi"
              />
            )}
          </View>
        }
        ListEmptyComponent={
          isLoading ? (
            <ActivityIndicator
              size="large"
              color={theme.primary}
              style={styles.empty}
              accessibilityLabel="Chargement des adhésions"
              accessibilityHint="Patientez quelques secondes"
            />
          ) : (
            <View style={styles.empty}>
              <AppText
                variant="body"
                align="center"
                style={{ color: theme.textSecondary }}
              >
                {hasError
                  ? "Impossible de charger les adhésions. Vérifiez votre connexion et réessayez."
                  : "Aucun membre dans cette liste."}
              </AppText>
              {hasError && (
                <AppButton
                  variant="outline"
                  size="compact"
                  title="Réessayer"
                  onPress={() => {
                    refresh().catch(() => {});
                  }}
                  testID="membership-retry"
                  accessibilityHint="Recharge les adhésions"
                />
              )}
            </View>
          )
        }
      />
      <PinnedHeader
        theme={theme}
        isDark={isDark}
        title="Adhésions"
        left={<BackButton onPress={() => navigation.goBack()} />}
        onHeightChange={setHeaderH}
      />
      {editing?.kind === "plan" && (
        <MembershipPlanModal
          theme={theme}
          plan={editing.plan}
          onSave={(values) => savePlan(editing.plan, values)}
          onRemove={() => {
            if (editing.plan) confirmRemovePlan(editing.plan);
          }}
          onClose={close}
        />
      )}
      {editing?.kind === "member" && (
        <RecordMembershipModal
          theme={theme}
          member={editing.member}
          plans={campaign?.plans ?? []}
          onSave={async (body) => {
            await recordForMember({ userId: editing.member.id, body });
            announce("Adhésion enregistrée");
          }}
          onRemove={() => confirmRemoveMembership(editing.member)}
          onClose={close}
        />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  content: { padding: 20 },
  header: { gap: 12, marginBottom: 12 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  followUpTitle: { marginTop: 12 },
  member: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 8,
  },
  empty: { marginTop: 32, gap: 16, alignItems: "center" },
});
