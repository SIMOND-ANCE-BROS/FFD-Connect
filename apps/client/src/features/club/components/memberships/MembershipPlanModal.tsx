import React, { useState } from "react";
import { StyleSheet, TextInput } from "react-native";
import { AppText } from "../../../../components/AppText";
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

  const field = (
    name: string,
    hint: string,
    props: React.ComponentProps<typeof TextInput>,
  ) => (
    <>
      <AppText
        variant="caption"
        style={{ color: theme.textSecondary }}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {name}
      </AppText>
      <TextInput
        accessibilityLabel={name}
        accessibilityHint={hint}
        placeholderTextColor={theme.placeholder}
        style={[styles.input, { borderColor: theme.border, color: theme.text }]}
        {...props}
      />
    </>
  );

  return (
    <FormModal
      theme={theme}
      title={plan ? "Modifier la formule" : "Nouvelle formule"}
      submitTitle="Enregistrer"
      submitDisabled={!label.trim() || !price.trim()}
      onSubmit={submit}
      onClose={onClose}
      destructive={
        plan ? { title: "Retirer la formule", onPress: onRemove } : undefined
      }
      testID="membership-plan-modal"
    >
      {field("Nom de la formule", "Par exemple Adulte", {
        value: label,
        onChangeText: setLabel,
        placeholder: "Ex. Adulte",
        maxLength: 80,
        testID: "membership-plan-label",
      })}
      {field("Prix en euros", "Zéro pour une formule gratuite", {
        value: price,
        onChangeText: setPrice,
        placeholder: "Ex. 250",
        keyboardType: "decimal-pad",
        maxLength: 10,
        testID: "membership-plan-price",
      })}
      {field("Description (facultatif)", "Ce que la formule comprend", {
        value: description,
        onChangeText: setDescription,
        placeholder: "Ex. Deux cours par semaine",
        maxLength: 300,
        multiline: true,
        testID: "membership-plan-description",
      })}
      {plan && (
        <AppText variant="caption" style={{ color: theme.textSecondary }}>
          Les adhésions déjà prises gardent leur nom et leur montant.
        </AppText>
      )}
    </FormModal>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    marginTop: 4,
    marginBottom: 12,
  },
});
