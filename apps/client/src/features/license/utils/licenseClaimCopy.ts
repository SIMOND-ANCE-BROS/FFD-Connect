import type { LicenseClaimDto } from "../../../services/api/license-claim-api";

type ClaimRejectionReason = NonNullable<LicenseClaimDto["rejectionReason"]>;

/** Same codes as the API, same wording as the back-office (#987). */
const REJECTION_LABELS: Record<ClaimRejectionReason, string> = {
  ILLEGIBLE: "Document illisible",
  NOT_AN_ATTESTATION: "Ce n'est pas une attestation de licence",
  NAME_MISMATCH: "Le nom ne correspond pas à celui de votre compte",
  NUMBER_MISMATCH: "Le numéro ne correspond pas à celui que vous avez saisi",
  OTHER: "Autre motif",
};

/** A code added server-side after this app version reads « Autre motif ». */
export function claimRejectionLabel(
  reason: LicenseClaimDto["rejectionReason"],
): string | null {
  if (!reason) return null;
  return Object.prototype.hasOwnProperty.call(REJECTION_LABELS, reason)
    ? REJECTION_LABELS[reason]
    : REJECTION_LABELS.OTHER;
}

/**
 * Banner of an account without a licence. While the state is not known
 * (server waking up, offline) it says what is certain: no licence yet.
 */
export function claimBannerCopy(claim: LicenseClaimDto | undefined): {
  title: string;
  hint: string;
} {
  switch (claim?.status) {
    case "PENDING":
      return {
        title: "Attestation en cours de vérification",
        hint: "Vous serez prévenu(e) dès que votre licence sera rattachée",
      };
    case "REJECTED":
      return {
        title: "Attestation refusée",
        hint: "Appuyez pour voir le motif et en envoyer une autre",
      };
    default:
      return {
        title: "Votre licence n'est pas encore rattachée",
        hint: "Appuyez pour envoyer votre attestation de licence",
      };
  }
}
