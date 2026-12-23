import { ChevronRight, Plus } from "lucide-react-native";
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { AppButton } from "../../../../components/AppButton";
import { AppText } from "../../../../components/AppText";
import type { AppTheme } from "../../../../context/ThemeContext";
import type {
  MembershipCampaignDto,
  MembershipPlanDto,
} from "../../../../services/api/club-membership-api";
import { joinA11yLabel } from "../../../../utils/a11y";
import { formatPrice, seasonLabel } from "../../../../utils/clubMembership";

interface MembershipCampaignCardProps {
  theme: AppTheme;
  campaign: MembershipCampaignDto;
  busy: boolean;
  onEditPlan: (plan: MembershipPlanDto | null) => void;
  onToggleOpen: () => void;
}

/** State of the season's campaign and its plans, edited by the club (#647). */
export function MembershipCampaignCard({
  theme,
  campaign,
  busy,
  onEditPlan,
  onToggleOpen,
}: MembershipCampaignCardProps) {
  const { isOpen, plans } = campaign;
  return (
    <View style={[styles.card, { backgroundColor: theme.surface }]}>
      <View style={styles.row}>
        <AppText
          variant="h3"
          accessibilityRole="header"
          style={[styles.flex1, { color: theme.text }]}
        >
          Saison {seasonLabel(campaign.season)}
        </AppText>
        <AppText
          variant="caption"
          weight="bold"
          color={isOpen ? theme.successText : theme.textSecondary}
          testID="membership-campaign-state"
        >
          {isOpen ? "Adhésions ouvertes" : "Adhésions fermées"}
        </AppText>
      </View>
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        {isOpen
          ? "Vos membres voient ces tarifs dans l'onglet Carrière et choisissent le leur."
          : plans.length === 0
            ? "Ajoutez vos tarifs d'adhésion, puis ouvrez les adhésions à vos membres."
            : "Vos membres ne voient pas encore ces tarifs."}
      </AppText>
      <AppText variant="caption" style={{ color: theme.textSecondary }}>
        Il s'agit de l'adhésion annuelle au club, pas des cours : ils ne se
        gèrent pas dans cette application.
      </AppText>

      {plans.map((plan) => (
        <TouchableOpacity
          key={plan.id}
          style={[styles.plan, { borderColor: theme.border }]}
          onPress={() => onEditPlan(plan)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel={joinA11yLabel([
            plan.label,
            formatPrice(plan.priceCents),
            plan.description,
          ])}
          accessibilityHint="Modifie ou retire le tarif"
          testID={`membership-plan-${plan.id}`}
        >
          <View style={styles.flex1}>
            <AppText variant="body" style={{ color: theme.text }}>
              {plan.label}
            </AppText>
            {plan.description ? (
              <AppText variant="caption" style={{ color: theme.textSecondary }}>
                {plan.description}
              </AppText>
            ) : null}
          </View>
          <AppText variant="body" weight="bold" color={theme.text}>
            {formatPrice(plan.priceCents)}
          </AppText>
          <ChevronRight size={18} color={theme.textSecondary} />
        </TouchableOpacity>
      ))}

      <View style={styles.actions}>
        <AppButton
          variant="outline"
          size="compact"
          title="Ajouter un tarif"
          icon={<Plus size={16} color={theme.primary} />}
          disabled={busy}
          onPress={() => onEditPlan(null)}
          testID="membership-add-plan"
          accessibilityHint="Ouvre le formulaire d'un tarif"
        />
        {(isOpen || plans.length > 0) && (
          <AppButton
            variant={isOpen ? "outline" : "primary"}
            size="compact"
            title={isOpen ? "Fermer les adhésions" : "Ouvrir les adhésions"}
            loading={busy}
            disabled={busy}
            onPress={onToggleOpen}
            testID="membership-toggle-open"
            accessibilityHint={
              isOpen
                ? "Vos membres ne pourront plus choisir de tarif"
                : "Vos membres pourront choisir un tarif"
            }
          />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, padding: 16, gap: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  flex1: { flex: 1 },
  plan: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    minHeight: 48,
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 4 },
});
