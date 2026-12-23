import React, { useState } from "react";
import { AppText } from "../../../../components/AppText";
import { FormModal } from "../../../../components/FormModal";
import { RadioRows } from "../../../../components/RadioRows";
import type { AppTheme } from "../../../../context/ThemeContext";
import type {
  MembershipFollowUpRowDto,
  MembershipPlanDto,
  RecordMembershipDto,
} from "../../../../services/api/club-membership-api";
import {
  formatPrice,
  PAYMENT_METHOD_OPTIONS,
  toOfflineMethod,
} from "../../../../utils/clubMembership";

type Status = RecordMembershipDto["status"];

const STATUS_OPTIONS: readonly { value: Status; label: string }[] = [
  { value: "PAID", label: "Règlement reçu" },
  { value: "PENDING_PAYMENT", label: "En attente du règlement" },
];

interface RecordMembershipModalProps {
  theme: AppTheme;
  member: MembershipFollowUpRowDto;
  plans: readonly MembershipPlanDto[];
  onSave: (body: RecordMembershipDto) => Promise<unknown>;
  onRemove: () => void;
  onClose: () => void;
}

/** The club records a member's membership and its payment (#647). */
export function RecordMembershipModal({
  theme,
  member,
  plans,
  onSave,
  onRemove,
  onClose,
}: RecordMembershipModalProps) {
  const { membership } = member;
  const current = membership?.planId ? membership : null;
  const [planId, setPlanId] = useState<string | null>(
    current?.planId ?? (plans.length === 1 ? plans[0].id : null),
  );
  const [method, setMethod] = useState(
    toOfflineMethod(membership?.paymentMethod),
  );
  const [status, setStatus] = useState<Status>("PAID");

  // The plan chosen keeps its agreed price, even edited or removed since.
  const options = plans.map((plan) => {
    const agreed = plan.id === current?.planId ? current : null;
    return {
      value: plan.id,
      label: agreed?.planLabel ?? plan.label,
      aside: formatPrice(agreed?.amountCents ?? plan.priceCents),
    };
  });
  if (current?.planId && !plans.some((plan) => plan.id === current.planId)) {
    options.unshift({
      value: current.planId,
      label: current.planLabel,
      aside: formatPrice(current.amountCents),
    });
  }

  return (
    <FormModal
      theme={theme}
      title={`Adhésion de ${member.firstName} ${member.lastName}`}
      submitTitle="Enregistrer"
      submitDisabled={!planId || !method}
      onSubmit={async () => {
        if (!planId || !method) return;
        await onSave({ planId, paymentMethod: method, status });
      }}
      onClose={onClose}
      destructive={
        membership?.status === "PENDING_PAYMENT"
          ? { title: "Retirer l'adhésion", onPress: onRemove }
          : undefined
      }
      testID="record-membership-modal"
    >
      {options.length === 0 ? (
        <AppText variant="body" style={{ color: theme.textSecondary }}>
          Ajoutez d'abord une formule d'adhésion.
        </AppText>
      ) : (
        <>
          <RadioRows
            theme={theme}
            title="Formule"
            options={options}
            value={planId}
            onChange={setPlanId}
            testID="record-plan"
          />
          <RadioRows
            theme={theme}
            title="Moyen de paiement"
            options={PAYMENT_METHOD_OPTIONS}
            value={method}
            onChange={setMethod}
            testID="record-method"
          />
          <RadioRows
            theme={theme}
            title="Règlement"
            options={STATUS_OPTIONS}
            value={status}
            onChange={setStatus}
            testID="record-status"
          />
        </>
      )}
    </FormModal>
  );
}
