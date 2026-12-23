import React, { useState } from "react";
import { AppText } from "../../../../components/AppText";
import { FormField } from "../../../../components/FormField";
import { FormModal } from "../../../../components/FormModal";
import type { AppTheme } from "../../../../context/ThemeContext";
import type { MembershipPlanDto } from "../../../../services/api/club-membership-api";
import { parsePrice, priceToInput } from "../../../../utils/clubMembership";

export interface PlanValues {
  label: string;
  description?: string;
  priceCents: number;
}

interface MembershipPlanModalProps {
  theme: AppTheme;
  /** null: new plan. */
  plan: MembershipPlanDto | null;
  onSave: (values: PlanValues) => Promise<unknown>;
  onRemove: () => void;
  onClose: () => void;
}

/** Adds or edits one membership plan of the club (#647). */
export function MembershipPlanModal({
  theme,
  plan,
  onSave,
  onRemove,
  onClose,
}: MembershipPlanModalProps) {
  const [label, setLabel] = useState(plan?.label ?? "");
  const [description, setDescription] = useState(plan?.description ?? "");
  const [price, setPrice] = useState(plan ? priceToInput(plan.priceCents) : "");

  const submit = async () => {
    const priceCents = parsePrice(price);
    if (priceCents === null) {
      throw new Error(
        "Saisissez un prix en euros, par exemple 250 ou 250,50 (10 000 € au plus).",
      );
    }
    await onSave({
      label: label.trim(),
      description: description.trim() || undefined,
      priceCents,
    });
  };

  return (
    <FormModal
      theme={theme}
      title={plan ? "Modifier le tarif" : "Nouveau tarif"}
      submitTitle="Enregistrer"
      submitDisabled={!label.trim() || !price.trim()}
      onSubmit={submit}
      onClose={onClose}
      destructive={
        plan ? { title: "Retirer le tarif", onPress: onRemove } : undefined
      }
      testID="membership-plan-modal"
    >
      <FormField
        theme={theme}
        label="Nom du tarif"
        hint="Par exemple Adulte"
        value={label}
        onChangeText={setLabel}
        placeholder="Ex. Adulte"
        maxLength={80}
        testID="membership-plan-label"
      />
      <FormField
        theme={theme}
        label="Prix en euros"
        hint="Zéro pour une adhésion gratuite"
        value={price}
        onChangeText={setPrice}
        placeholder="Ex. 250"
        keyboardType="decimal-pad"
        maxLength={10}
        testID="membership-plan-price"
      />
      <FormField
        theme={theme}
        label="Description (facultatif)"
        hint="À qui ce tarif s'adresse"
        value={description}
        onChangeText={setDescription}
        placeholder="Ex. À partir de 18 ans"
        maxLength={300}
        multiline
        testID="membership-plan-description"
      />
      {plan && (
        <AppText variant="caption" style={{ color: theme.textSecondary }}>
          Les adhésions déjà prises gardent leur nom et leur montant.
        </AppText>
      )}
    </FormModal>
  );
}
