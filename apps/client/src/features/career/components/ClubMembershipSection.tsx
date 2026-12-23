import { IdCard } from "lucide-react-native";
import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { AppButton } from "../../../components/AppButton";
import { AppText } from "../../../components/AppText";
import { FormModal } from "../../../components/FormModal";
import { RadioRows } from "../../../components/RadioRows";
import type { AppTheme } from "../../../context/ThemeContext";
import type {
  ChooseMembershipDto,
  MyMembershipCampaignDto,
} from "../../../services/api/club-membership-api";
import { announce } from "../../../utils/announce";
import {
  formatPrice,
  PAYMENT_METHOD_OPTIONS,
  paymentMethodLabel,
  seasonLabel,
  toOfflineMethod,
} from "../../../utils/clubMembership";

type Choose = (args: {
  season: number;
  body: ChooseMembershipDto;
}) => Promise<unknown>;

interface ClubMembershipSectionProps {
  theme: AppTheme;
  campaigns: readonly MyMembershipCampaignDto[];
  onChoose: Choose;
}

function statusText({ isOpen, membership }: MyMembershipCampaignDto): string {
  if (!membership) return "Votre club a ouvert les adhésions.";
  const chosen = `${membership.planLabel}, ${formatPrice(membership.amountCents)}`;
  if (membership.status === "PAID") {
    return `${chosen}. Votre club a bien reçu votre règlement.`;
  }
  const todo = `${chosen}. À régler auprès de votre club (${paymentMethodLabel(membership.paymentMethod).toLowerCase()}).`;
  return isOpen
    ? todo
    : `${todo} Les adhésions sont fermées : contactez votre club pour changer de formule.`;
}

/** The member's club membership in the Career tab (#647); hidden if none. */
export function ClubMembershipSection({
  theme,
  campaigns,
  onChoose,
}: ClubMembershipSectionProps) {
  const [editing, setEditing] = useState<MyMembershipCampaignDto | null>(null);
  if (campaigns.length === 0) return null;
  return (
    <View style={styles.section} testID="club-membership-section">
      <View style={styles.titleRow}>
        <IdCard size={22} color={theme.primary} />
        <AppText
          variant="h2"
          accessibilityRole="header"
          style={{ color: theme.text }}
        >
          Adhésion au club
        </AppText>
      </View>
      {campaigns.map((campaign) => (
        <View
          key={campaign.season}
          style={[
            styles.card,
            { backgroundColor: theme.surface, borderColor: theme.border },
          ]}
          testID={`club-membership-${campaign.season}`}
        >
          <AppText variant="h3" style={{ color: theme.text }}>
            Saison {seasonLabel(campaign.season)}
          </AppText>
          <AppText variant="body" style={{ color: theme.textSecondary }}>
            {statusText(campaign)}
          </AppText>
          {campaign.isOpen && campaign.membership?.status !== "PAID" && (
            <AppButton
              size="compact"
              variant={campaign.membership ? "outline" : "primary"}
              title={
                campaign.membership
                  ? "Modifier mon choix"
                  : "Choisir ma formule"
              }
              onPress={() => setEditing(campaign)}
              testID={`club-membership-choose-${campaign.season}`}
              accessibilityHint="Ouvre la liste des formules de votre club"
            />
          )}
        </View>
      ))}
      {editing && (
        <ChooseMembershipModal
          theme={theme}
          campaign={editing}
          onChoose={onChoose}
          onClose={() => setEditing(null)}
        />
      )}
    </View>
  );
}

interface ChooseMembershipModalProps {
  theme: AppTheme;
  campaign: MyMembershipCampaignDto;
  onChoose: Choose;
  onClose: () => void;
}

function ChooseMembershipModal({
  theme,
  campaign,
  onChoose,
  onClose,
}: ChooseMembershipModalProps) {
  const { season, plans, membership } = campaign;
  const [planId, setPlanId] = useState<string | null>(
    // A plan removed by the club since cannot be chosen again.
    plans.find((plan) => plan.id === membership?.planId)?.id ?? null,
  );
  const [method, setMethod] = useState(
    toOfflineMethod(membership?.paymentMethod),
  );
  return (
    <FormModal
      theme={theme}
      title={`Adhésion ${seasonLabel(season)}`}
      submitTitle="Valider mon choix"
      submitDisabled={!planId || !method}
      onSubmit={async () => {
        if (!planId || !method) return;
        await onChoose({ season, body: { planId, paymentMethod: method } });
        announce("Votre choix est transmis à votre club");
      }}
      onClose={onClose}
      testID="choose-membership-modal"
    >
      <RadioRows
        theme={theme}
        title="Formule"
        options={plans.map((plan) => ({
          value: plan.id,
          label: plan.label,
          detail: plan.description,
          aside: formatPrice(plan.priceCents),
        }))}
        value={planId}
        onChange={setPlanId}
        testID="choose-plan"
      />
      <RadioRows
        theme={theme}
        title="Je réglerai mon club par"
        options={PAYMENT_METHOD_OPTIONS}
        value={method}
        onChange={setMethod}
        testID="choose-method"
      />
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        Aucun paiement n'a lieu dans l'application. Votre club confirmera la
        réception de votre règlement.
      </AppText>
    </FormModal>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 24, gap: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  card: {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
    alignItems: "flex-start",
  },
});
