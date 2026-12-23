import type {
  AdminLicenseClaimDetailDto,
  AdminLicenseClaimListItemDto,
  LicenseClaimStatus,
} from '../api/generated/types.gen';

export type ClaimTab = Extract<LicenseClaimStatus, 'PENDING' | 'APPROVED' | 'REJECTED'>;

export const CLAIM_TABS: { value: ClaimTab; label: string }[] = [
  { value: 'PENDING', label: 'À traiter' },
  { value: 'APPROVED', label: 'Acceptées' },
  { value: 'REJECTED', label: 'Refusées' },
];

export const CLAIM_BADGES: Record<LicenseClaimStatus, { label: string; color: string }> = {
  AWAITING_PROOF: { label: 'Attestation attendue', color: 'gray' },
  PENDING: { label: 'À traiter', color: 'yellow' },
  APPROVED: { label: 'Acceptée', color: 'green' },
  REJECTED: { label: 'Refusée', color: 'red' },
};

export type ClaimRejectionReason = NonNullable<AdminLicenseClaimDetailDto['rejectionReason']>;

/** Same codes and order as the API (LICENSE_CLAIM_REJECTION_REASONS). */
export const CLAIM_REJECTION_LABELS: Record<ClaimRejectionReason, string> = {
  ILLEGIBLE: 'Document illisible',
  NOT_AN_ATTESTATION: 'Ce n’est pas une attestation de licence',
  NAME_MISMATCH: 'Le nom ne correspond pas au compte',
  NUMBER_MISMATCH: 'Le numéro ne correspond pas',
  OTHER: 'Autre motif',
};

/** What the automatic reading found, as a hint for the person who decides. */
export function readingSummary(
  claim: Pick<AdminLicenseClaimListItemDto, 'numberMatches' | 'nameMatches'>,
): string {
  const found = (value: boolean | null) => (value ? 'retrouvé' : 'non retrouvé');
  return `Numéro ${found(claim.numberMatches)}, nom ${found(claim.nameMatches)}`;
}

export function claimReviewer(
  claim: Pick<AdminLicenseClaimListItemDto, 'reviewedBy' | 'decidedAutomatically'>,
): string {
  if (claim.decidedAutomatically) return 'Lecture automatique';
  if (claim.reviewedBy) return `${claim.reviewedBy.firstName} ${claim.reviewedBy.lastName}`;
  return 'Administrateur supprimé';
}

export interface ClaimsUrlState {
  status: ClaimTab;
  page: number;
}

/** Filter kept in the URL: `?status=REJECTED&page=2` (defaults omitted). */
export function readClaimParams(params: URLSearchParams): ClaimsUrlState {
  const page = Number(params.get('page'));
  return {
    status: CLAIM_TABS.find((tab) => tab.value === params.get('status'))?.value ?? 'PENDING',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** New params with `patch` applied; a tab change goes back to the first page. */
export function writeClaimParams(
  current: URLSearchParams,
  patch: Partial<ClaimsUrlState>,
): URLSearchParams {
  const next = { ...readClaimParams(current), page: 1, ...patch };
  const params = new URLSearchParams();
  if (next.status !== 'PENDING') params.set('status', next.status);
  if (next.page > 1) params.set('page', String(next.page));
  return params;
}
