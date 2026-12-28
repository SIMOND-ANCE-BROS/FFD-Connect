import type {
  PartnerSearchReportReason,
  PartnerSearchReportStatus,
} from '../api/generated/types.gen';

export const REPORT_REASON_LABELS: Record<PartnerSearchReportReason, string> = {
  INAPPROPRIATE_PHOTO: 'Photo déplacée',
  INAPPROPRIATE_MESSAGE: 'Message déplacé',
  HARASSMENT: 'Harcèlement',
  FALSE_PROFILE: 'Faux profil',
  MINOR: 'Personne mineure',
  OTHER: 'Autre motif',
};

export const REPORT_BADGES: Record<PartnerSearchReportStatus, { label: string; color: string }> = {
  OPEN: { label: 'À traiter', color: 'yellow' },
  DISMISSED: { label: 'Sans suite', color: 'gray' },
  SUSPENDED: { label: 'Accès suspendu', color: 'red' },
};

export type PartnerTab = 'photos' | 'reports' | 'dismissed' | 'suspended';

export const PARTNER_TABS: { value: PartnerTab; label: string }[] = [
  { value: 'photos', label: 'Photos à vérifier' },
  { value: 'reports', label: 'Signalements' },
  { value: 'suspended', label: 'Accès suspendus' },
  { value: 'dismissed', label: 'Sans suite' },
];

/** Status of the reports shown in a tab. */
export const TAB_STATUS: Record<Exclude<PartnerTab, 'photos'>, PartnerSearchReportStatus> = {
  reports: 'OPEN',
  suspended: 'SUSPENDED',
  dismissed: 'DISMISSED',
};

export interface PartnerUrlState {
  tab: PartnerTab;
  page: number;
}

/** Tab kept in the URL: `?tab=reports&page=2` (defaults omitted). */
export function readPartnerParams(params: URLSearchParams): PartnerUrlState {
  const page = Number(params.get('page'));
  return {
    tab: PARTNER_TABS.find((tab) => tab.value === params.get('tab'))?.value ?? 'photos',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/** New params with `patch` applied; a tab change goes back to the first page. */
export function writePartnerParams(
  current: URLSearchParams,
  patch: Partial<PartnerUrlState>,
): URLSearchParams {
  const next = { ...readPartnerParams(current), page: 1, ...patch };
  const params = new URLSearchParams();
  if (next.tab !== 'photos') params.set('tab', next.tab);
  if (next.page > 1) params.set('page', String(next.page));
  return params;
}
